import express from 'express';
import cors from 'cors';
import { createServer} from 'http';
import { Server} from 'socket.io';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Guard Gemini client initialization so cloud deployments boot cleanly even before GEMINI_API_KEY is set
const ai = process.env.GEMINI_API_KEY
    ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
    : null;

// Issue #9: Configurable CORS origins for production cloud deployment (Render + Vercel)
const rawOrigins = (process.env.CLIENT_ORIGIN || '*').trim();
const allowedOrigins = rawOrigins === '*'
    ? '*'
    : rawOrigins.split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(Boolean);

const corsOptions = {
    origin: allowedOrigins,
    methods: ['GET', 'POST'],
    credentials: allowedOrigins !== '*'
};

const app = express();
app.use(cors(corsOptions));

const httpServer = createServer(app);
const io = new Server(httpServer,{
    maxHttpBufferSize: 10 * 1024 * 1024, // 10MB limit to safely carry Base64 payloads up to 5MB raw files
    cors: corsOptions
});

// Issue #8: Media upload limits (5MB raw file -> ~6.7MB Base64 data URL)
const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_BASE64_LENGTH = Math.ceil(MAX_FILE_SIZE_BYTES * 1.4) + 256;

function validateMediaPayload({ type, fileData, fileName, fileSize }) {
    if (type !== 'image' && type !== 'file') {
        return { valid: false, message: 'Invalid media type.' };
    }
    if (typeof fileData !== 'string' || !fileData.startsWith('data:')) {
        return { valid: false, message: 'Invalid file data payload.' };
    }
    if (type === 'image' && !fileData.startsWith('data:image/')) {
        return { valid: false, message: 'Invalid image data URL.' };
    }
    if (fileData.length > MAX_BASE64_LENGTH || (typeof fileSize === 'number' && fileSize > MAX_FILE_SIZE_BYTES)) {
        return { valid: false, message: 'File exceeds the 5MB size limit.' };
    }
    if (typeof fileName !== 'string' || !fileName.trim()) {
        return { valid: false, message: 'Missing file name.' };
    }
    return { valid: true };
}

// Serve static frontend files from the client folder
app.use(express.static(path.join(__dirname, '../client')));

// Issue #9: Health check endpoint for Render / Railway cloud monitoring
app.get('/health', (_req, res) => {
    res.status(200).json({
        status: 'ok',
        uptime: Math.round(process.uptime()),
        activeUsers: users.size,
        activeGroups: groups.size,
        aiConfigured: Boolean(ai)
    });
});

// In-memory store: Map<socketId, username>
const users = new Map();

// Map<groupId, { name, creator, members: Set<username> }>
const groups = new Map();

// Generate deterministic 1-on-1 room ID (e.g. "dm_alice_bob")
function getPrivateRoomId(usernameA, usernameB){
    return `dm_${[usernameA, usernameB].map(u => u.toLowerCase()).sort().join('_')}`;
}

// Generate many-on-many room ID (e.g. "group_id")
function getPublicRoomId(groupName){
    return `group_${groupName.trim().toLowerCase()}`;
}

// Find active socket.id by username
function getSocketIdbyUsername(Username){
    for(const [id,username] of users.entries()){
        if(username.toLowerCase() == Username.toLowerCase()){
            return id;
        }
    }
    return null;
}

function getGroupList() {
    return Array.from(groups.values()).map(g => ({
        id: g.id,
        name: g.name,
        creator: g.creator,
        memberCount: g.members.size,
        members: Array.from(g.members)
    }));
}

// Listen for incoming socket connections from clients
io.on('connection',(socket)=>{
    console.log(`Clients connected: ${socket.id}`);

    socket.on('register_username', (username,callback)=>{
        const trimmed = username?.trim();

        if(!trimmed){
            return callback({success: false, message: 'Username cannot be blank.'});
        }

        // Check if username already taken (case-insensitive)
        const isTaken = Array.from(users.values()).some(
            (u) => u.toLowerCase() === trimmed.toLowerCase()
        );

        if(isTaken){
            return callback({success: false, message: 'This username already existed'});
        }

        // Store user mapping
        users.set(socket.id,trimmed);
        socket.username = trimmed;

        // Acknowledge success to the registering client
        callback({success: true, message: 'Create new user successfully'});

        // Broadcast updated user list to ALL connected clients
        const userList = Array.from(users.values());
        io.emit('user_list_update', userList);

        // R9: Send already existing groups to THIS new user
        socket.emit('group_list_update', getGroupList());
        
        console.log(`Registered: ${trimmed},Total Counts: ${users.size}`);
    });

    socket.on('start_private_group', ({targetUsername},callback)=>{
        const username = users.get(socket.id);

        if(!username){
            return callback({success: false, message: `Cannot find username: ${socket.username}`});
        }

        // Generate deterministic room ID
        const roomId = getPrivateRoomId(username,targetUsername);

        // Join both client sockets into this isolated room
        socket.join(roomId);

        const targetSocketId = getSocketIdbyUsername(targetUsername);
        const targetSocket = io.sockets.sockets.get(targetSocketId);

        if(targetSocket){
            targetSocket.join(roomId);
        }

        console.log(`[Room Joined] Room: ${roomId} | Members: ${username} & ${targetUsername}`);

        callback({
            success: true,
            roomId,
            targetUsername
        })
    });

    socket.on('send_private_message', async ({ targetUsername, message = '', type = 'text', fileData, fileName, fileSize, mimeType }, callback)=>{
        const sender = users.get(socket.id);
        if(!sender){
            return callback?.({ success: false, message: 'User is not registered.' });
        }

        const isMedia = type === 'image' || type === 'file';
        if (isMedia) {
            const check = validateMediaPayload({ type, fileData, fileName, fileSize });
            if (!check.valid) {
                return callback?.({ success: false, message: check.message });
            }
        } else if (typeof message !== 'string' || !message.trim()) {
            return callback?.({ success: false, message: 'Message cannot be empty.' });
        }
    
        const roomId = getPrivateRoomId(sender,targetUsername);

        console.log(`Private room ID: ${roomId}, Sender: ${socket.username}, Receiver: ${targetUsername}, Type: ${type}`);

        // Emit with EVENT NAME as 1st argument, and PAYLOAD as 2nd argument
        io.to(roomId).emit('receive_private_message',{
            sender: sender,
            receiver: targetUsername,
            type: isMedia ? type : 'text',
            data: typeof message === 'string' ? message : '',
            fileData: isMedia ? fileData : undefined,
            fileName: isMedia ? fileName.trim() : undefined,
            fileSize: isMedia ? fileSize : undefined,
            mimeType: isMedia ? mimeType : undefined,
            timestamp: new Date().toLocaleTimeString()
        });

        callback?.({ success: true });

        // Check if message starts with @ai
        if(typeof message === 'string' && message.startsWith('@ai ')){
            const prompt = message.slice(4).trim();
            if(!prompt) return;

            if(!ai){
                io.to(roomId).emit('receive_private_message',{
                    sender: "Gemini AI",
                    receiver: targetUsername,
                    promptSender: sender,
                    type: 'text',
                    data: 'AI assistant is not configured on this server (missing GEMINI_API_KEY).',
                    timestamp: new Date().toLocaleTimeString()
                });
                return;
            }

            try{
                const response = await ai.models.generateContent({
                    model: 'gemini-3.5-flash-lite',
                    contents: prompt
                });

                io.to(roomId).emit('receive_private_message',{
                    sender: "Gemini AI",
                    receiver: targetUsername,
                    promptSender: sender,
                    type: 'text',
                    data: response.text,
                    timestamp: new Date().toLocaleTimeString()
                });
            }catch(err){
                console.error('Gemini API Error:', err);
            }
        }
    });

    socket.on('start_public_group', ({groupName},callback)=>{
        const username = users.get(socket.id);
        
        if(!username){
            return callback({success: false, message: `Cannot find username: ${socket.username}`});
        }

        if(!groupName){
            return callback({success: false, message: `Cannot find groupName`});
        }

        const trimmed = groupName.trim();
        const roomId = getPublicRoomId(groupName);
        
        let isGroupNameExisted = false;
        for (const [id, groupDetail] of groups.entries()) {
            if (groupDetail.name.toLowerCase() === trimmed.toLowerCase()) {
                isGroupNameExisted = true;
                break; // Stop immediately once found!
            }
        }

        if(isGroupNameExisted){
            return callback({success: false, message: `Groupname: ${groupName} is already existed.`});
        }
        
        // Save group in memory
        groups.set(roomId, {
            id: roomId, 
            name: trimmed,
            creator: username, 
            members: new Set([username])
        });

        socket.join(roomId);
        callback({ success: true, roomId, groupName: groupName.trim() });

        // Send updated group list to everyone online!
        const groupList = getGroupList();
        
        io.emit('group_list_update', groupList);
    });

    socket.on('join_public_group', (groupName, callback)=>{
        const username = users.get(socket.id);
        let isInRoom = false;

        const trimmed = groupName.trim();
        const groupId = getPublicRoomId(groupName);
        const groupDetail = groups.get(groupId);

        if (!groupDetail) {
            return callback({ success: false, message: `Group does not exist` });
        }

        for(const userJoin of groupDetail.members){
            if(userJoin.toLowerCase() === username.toLowerCase()){
                isInRoom = true;
                break;
            }
        }

        if(isInRoom){
            return callback({success: false, message: `User has already joined the room`});
        }

        groupDetail.members.add(username);

        socket.join(groupId);

        callback({
            success: true,
            roomId: groupId,
            name: groupName
        });

        // Broadcast updated member count/list to ALL clients (R9)
        io.emit('group_list_update', getGroupList());
    });

    socket.on('send_group_message', async ({message = '', groupName, type = 'text', fileData, fileName, fileSize, mimeType}, callback)=>{
        const username = users.get(socket.id);

        if(!username){
            return callback?.({success: false, message: `Username does not exist` });
        };

        const isMedia = type === 'image' || type === 'file';
        if (isMedia) {
            const check = validateMediaPayload({ type, fileData, fileName, fileSize });
            if (!check.valid) {
                return callback?.({ success: false, message: check.message });
            }
        } else if (typeof message !== 'string' || !message.trim()) {
             return callback?.({success: false, message: `Message not found` });
        }
        
        // Get the group directly by its ID (No loop needed!)
        const roomId = getPublicRoomId(groupName);
        const groupDetail = groups.get(roomId);

        // Check if group exists
        if (!groupDetail) {
            return callback?.({ success: false, message: `Group "${groupName}" does not exist` });
        }

        // R11 Check: Is the sender actually a member of THIS group?
        if (!groupDetail.members.has(username)) {
            return callback?.({ success: false, message: 'You must join this group first!' });
        }

       // Emit with EVENT NAME as 1st argument, and PAYLOAD as 2nd argument
        io.to(roomId).emit('receive_group_message',{
            sender: username,
            groupName: groupDetail.name,
            type: isMedia ? type : 'text',
            data: typeof message === 'string' ? message : '',
            fileData: isMedia ? fileData : undefined,
            fileName: isMedia ? fileName.trim() : undefined,
            fileSize: isMedia ? fileSize : undefined,
            mimeType: isMedia ? mimeType : undefined,
            timestamp: new Date().toLocaleTimeString()
        });

        callback?.({ success: true });

        // Check if message starts with @ai
        if(typeof message === 'string' && message.startsWith('@ai ')){
            const prompt = message.slice(4).trim();
            if(!prompt) return;

            if(!ai){
                io.to(roomId).emit('receive_group_message',{
                    sender: "Gemini AI",
                    groupName: groupDetail.name,
                    type: 'text',
                    data: 'AI assistant is not configured on this server (missing GEMINI_API_KEY).',
                    timestamp: new Date().toLocaleTimeString()
                });
                return;
            }

            try{
                const response = await ai.models.generateContent({
                    model: 'gemini-3.5-flash-lite',
                    contents: prompt
                });

                io.to(roomId).emit('receive_group_message',{
                    sender: "Gemini AI",
                    groupName: groupDetail.name,
                    type: 'text',
                    data: response.text,
                    timestamp: new Date().toLocaleTimeString()
                });
            }catch(err){
                console.error('Gemini API Error:', err);
            }
        }
    });

    socket.on('typing_start', ({targetUsername, groupName})=>{
        const sender = users.get(socket.id);
        if(!sender) return;

        if(targetUsername){
            const roomId = getPrivateRoomId(sender, targetUsername);
            socket.to(roomId).emit('user_typing_start', {sender, targetUsername});
        }else if(groupName){
            const roomId = getPublicRoomId(groupName);
            socket.to(roomId).emit('user_typing_start', {sender, groupName});
        }
    });

    socket.on('typing_stop', ({targetUsername, groupName})=>{
        const sender = users.get(socket.id);
        if(!sender) return;

        if(targetUsername){
            const roomId = getPrivateRoomId(sender, targetUsername);
            socket.to(roomId).emit('user_typing_stop', {sender, targetUsername});
        }else if(groupName){
            const roomId = getPublicRoomId(groupName);
            socket.to(roomId).emit('user_typing_stop', {sender, groupName});
        }
    });

    socket.on('disconnect', () => {
        if(users.has(socket.id)){
            const username = socket.username;
            users.delete(socket.id);

            // Tell ALL REMAINING clients that the user list has changed!
            const userList = Array.from(users.values());
            io.emit('user_list_update', userList);

            console.log(`User left ${username}|Remaining User: ${users.size}`);
        }
        
        console.log(`Client disconnected: ${socket.id}`);
    });
});

const PORT = process.env.PORT || 3000;

// Bind the server to TCP port (0.0.0.0 for cloud containers like Render/Railway)
httpServer.listen(PORT, '0.0.0.0', ()=>{
    console.log(`Server listening on http://localhost:${PORT} (CORS: ${rawOrigins})`);
});