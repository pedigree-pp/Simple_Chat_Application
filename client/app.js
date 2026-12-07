// ==============================================================================
// CLIENT CONTROLLER (client/app.js)
// Real-Time Socket.IO Multi-Client Chat Client
// ==============================================================================

// Establish full-duplex WebSocket connection (wss:// in HTTPS production, ws:// locally)
const SERVER_URL = (window.APP_CONFIG?.SERVER_URL || '').trim().replace(/\/+$/, '');
const socket = SERVER_URL
  ? io(SERVER_URL, { transports: ['websocket', 'polling'] })
  : io({ transports: ['websocket', 'polling'] });

// ------------------------------------------------------------------------------
// GLOBAL APPLICATION STATE
// ------------------------------------------------------------------------------
let currentUser = null;        // Authenticated username of this client session
let activeTargetUser = null;   // Active 1-on-1 chat partner currently opened
let activeGroup = null;        // Active group chat currently opened: { name }

// In-Memory Chat History Cache: Map<conversationKey, Array<MessageObject>>
// Keeps messages persisted across switching between different chat rooms
const chatHistories = new Map();

// ------------------------------------------------------------------------------
// DOM ELEMENT REFERENCES
// ------------------------------------------------------------------------------
// Screen Containers
const loginScreen = document.getElementById('login-screen');
const chatDashboard = document.getElementById('chat-dashboard');

// Issue #2: Registration Elements
const loginForm = document.getElementById('login-form');
const usernameInput = document.getElementById('username-input');
const loginError = document.getElementById('login-error');

// Issue #2: Directory & Presence Elements
const userListEl = document.getElementById('user-list');
const userCountEl = document.getElementById('user-count');
const myUsernameEl = document.getElementById('my-username');
const myAvatarEl = document.getElementById('my-avatar');
const logoutBtn = document.getElementById('logout-btn');

// Issue #4 & #5: Public Group Directory Elements
const groupListEl = document.getElementById('group-list');
const createGroupBtn = document.getElementById('create-group-btn');

// Issue #3 (R6): Dedicated Chat Pane Elements
const emptyState = document.getElementById('empty-state');
const activeChat = document.getElementById('active-chat');
const chatPartnerName = document.getElementById('chat-partner-name');
const chatPartnerAvatar = document.getElementById('chat-partner-avatar');
const messageFeed = document.getElementById('message-feed');
const messageForm = document.getElementById('message-form');
const messageInput = document.getElementById('message-input');

// Issue #7: Typing Indicator DOM & State
const typingIndicator = document.getElementById('typing-indicator');
const typingText = document.getElementById('typing-text');
let isTyping = false;
let typingTimeout = null;

// Issue #8: Inline File & Image Sharing DOM & State
const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB limit
const fileInput = document.getElementById('file-input');
const attachBtn = document.getElementById('attach-btn');
const attachmentPreview = document.getElementById('attachment-preview');
const previewThumb = document.getElementById('preview-thumb');
const previewFileIcon = document.getElementById('preview-file-icon');
const previewFileName = document.getElementById('preview-file-name');
const previewFileSize = document.getElementById('preview-file-size');
const removeAttachmentBtn = document.getElementById('remove-attachment-btn');

// Issue #8: Full-Size Image Lightbox DOM
const imageLightbox = document.getElementById('image-lightbox');
const lightboxCloseBtn = document.getElementById('lightbox-close-btn');
const lightboxImg = document.getElementById('lightbox-img');
const lightboxFilename = document.getElementById('lightbox-filename');
const lightboxDownload = document.getElementById('lightbox-download');

let pendingAttachment = null; // { type: 'image'|'file', fileData, fileName, fileSize, mimeType }


// ==============================================================================
// ISSUE #2 (R3): USERNAME REGISTRATION & ATOMIC VALIDATION
// ==============================================================================
loginForm.addEventListener('submit', (e) => {
  e.preventDefault();
  loginError.classList.add('hidden');
  loginError.textContent = '';

  const name = usernameInput.value.trim();
  if (!name) {
    showError('Username cannot be blank.');
    return;
  }

  // Send registration request to server with an Acknowledgement (ACK) callback
  socket.emit('register_username', name, (response) => {
    if (response.success) {
      currentUser = name;
      showDashboard();
    } else {
      // Duplicate or invalid username rejected by server
      showError(response.message);
    }
  });
});

function showError(msg) {
  loginError.textContent = msg;
  loginError.classList.remove('hidden');
}

function showDashboard() {
  loginScreen.classList.add('hidden');
  chatDashboard.classList.remove('hidden');
  myUsernameEl.textContent = currentUser;
  myAvatarEl.textContent = currentUser.slice(0, 2).toUpperCase();
}


// ==============================================================================
// ISSUE #2 (R4): REAL-TIME CONNECTED USER DIRECTORY & SELECTION (R6)
// ==============================================================================
// Listen for server broadcast whenever a client connects or disconnects
socket.on('user_list_update', (users) => {
  renderUserList(users);
});

function renderUserList(users) {
  userCountEl.textContent = `${users.length} online`;
  userListEl.innerHTML = '';

  users.forEach((username) => {
    const isMe = username === currentUser;
    const isCurrentlyActive = username === activeTargetUser;
    const li = document.createElement('li');

    // Apply interactive classes (highlight if active, distinct style if self)
    li.className = `user-item ${isMe ? 'is-me' : ''} ${isCurrentlyActive ? 'active' : ''}`;

    li.innerHTML = `
      <div class="avatar">${username.slice(0, 2).toUpperCase()}</div>
      <span>${username} ${isMe ? '<strong>(You)</strong>' : ''}</span>
    `;

    // ISSUE #3 (R5, R6): Clicking another peer initiates 1-on-1 private messaging
    if (!isMe) {
      li.addEventListener('click', () => {
        openPrivateChat(username);
      });
    }

    userListEl.appendChild(li);
  });
}


// ==============================================================================
// ISSUE #4 (R8): GROUP CHAT CREATION
// ==============================================================================
createGroupBtn.addEventListener('click', () => {
  const groupName = prompt('Enter a unique name for your new group chat:');
  if (!groupName || !groupName.trim()) return;

  // Emit 'start_public_group' event to server
  socket.emit('start_public_group', { groupName: groupName.trim() }, (response) => {
    if (!response.success) {
      alert(`Error creating group: ${response.message}`);
    } else {
      console.log(`[Group Created]: ${response.groupName}`);
      openGroupChat({ name: response.groupName });
    }
  });
});


// ==============================================================================
// ISSUE #4 (R9) & ISSUE #5 (R10): PUBLIC GROUP DIRECTORY & JOIN BUTTON
// ==============================================================================
socket.on('group_list_update', (groups) => {
  renderGroupList(groups);
});

function renderGroupList(groups) {
  groupListEl.innerHTML = '';

  if (!groups || groups.length === 0) {
    groupListEl.innerHTML = '<li class="empty-hint" style="color:#64748b; font-size:0.8rem; padding:0.5rem;">No groups yet</li>';
    return;
  }

  groups.forEach((g) => {
    // Check if the currently logged-in user is already in this group's members
    const isMember = g.members && g.members.some(m => m.toLowerCase() === currentUser?.toLowerCase());
    const isCurrentlyActive = activeGroup && activeGroup.name === g.name;

    const li = document.createElement('li');
    li.className = `group-item ${isCurrentlyActive ? 'active' : ''}`;
    li.dataset.name = g.name;

    li.innerHTML = `
      <div class="group-item-header">
        <span class="group-item-name">👥 ${escapeHtml(g.name)}</span>
        <span class="group-member-count">${g.memberCount} ${g.memberCount === 1 ? 'member' : 'members'}</span>
      </div>
      <div class="group-members-preview" title="${escapeHtml(g.members.join(', '))}">
        Members: ${escapeHtml(g.members.join(', '))}
      </div>
      <div class="group-actions">
        ${
          isMember
            ? '<span class="badge-joined">✓ Joined</span>'
            : `<button class="btn-join-group" data-name="${escapeHtml(g.name)}">+ Join</button>`
        }
      </div>
    `;

    // ISSUE #5: If already joined, clicking group card opens the group chat room
    if (isMember) {
      li.style.cursor = 'pointer';
      li.addEventListener('click', (e) => {
        if (e.target.tagName === 'BUTTON') return;
        openGroupChat(g);
      });
    }

    // ISSUE #5 (R10): Voluntary Opt-in Join button handler
    const joinBtn = li.querySelector('.btn-join-group');
    if (joinBtn) {
      joinBtn.addEventListener('click', () => {
        socket.emit('join_public_group', g.name, (response) => {
          if (response.success) {
            console.log(`[Group Joined successfully]: ${g.name}`);
            openGroupChat(g);
          } else {
            alert(`Could not join group: ${response.message}`);
          }
        });
      });
    }

    groupListEl.appendChild(li);
  });
}


// ==============================================================================
// ISSUE #3 (R5, R6): JOIN DEDICATED PRIVATE ROOM & SWITCH WORKSPACE
// ==============================================================================
function openPrivateChat(targetUsername) {
  activeTargetUser = targetUsername;
  activeGroup = null; // Clear active group

  // R6: Switch right-hand pane from Empty Placeholder to Active Chat Room
  emptyState.classList.add('hidden');
  activeChat.classList.remove('hidden');

  // Update header with partner's details
  chatPartnerName.textContent = targetUsername;
  chatPartnerAvatar.textContent = targetUsername.slice(0, 2).toUpperCase();

  // Highlight the active user in the sidebar directory
  document.querySelectorAll('.user-item').forEach((el) => {
    const isPartner = el.querySelector('span')?.textContent?.startsWith(targetUsername);
    el.classList.toggle('active', !!isPartner);
  });
  document.querySelectorAll('.group-item').forEach((el) => el.classList.remove('active'));

  // Render previous conversation history from cache (if any exists)
  renderMessagesForActiveChat();

  // Reset typing indicator display and local typing state
  typingIndicator.classList.add('hidden');
  if (isTyping) {
    clearTimeout(typingTimeout);
    stopTyping();
  }
  clearPendingAttachment();

  // Focus message input box ready for typing
  messageInput.placeholder = `Type a private message to ${targetUsername}...`;
  messageInput.focus();

  // R5: Inform server to join both sockets into the dedicated 1-on-1 room (e.g. 'dm_alice_bob')
  socket.emit('start_private_group', { targetUsername }, (response) => {
    console.log('[Room Joined Response]:', response);
  });
}


// ==============================================================================
// ISSUE #5 (R11): OPEN DEDICATED GROUP CHAT ROOM
// ==============================================================================
function openGroupChat(group) {
  activeGroup = group;
  activeTargetUser = null; // Clear private partner

  // Switch right-side pane from Empty State to Active Chat
  emptyState.classList.add('hidden');
  activeChat.classList.remove('hidden');

  // Set header to show group info
  chatPartnerName.textContent = group.name;
  chatPartnerAvatar.textContent = '👥';
  messageInput.placeholder = `Message #${group.name}...`;

  // Highlight this group card in the sidebar
  document.querySelectorAll('.group-item').forEach(el => {
    el.classList.toggle('active', el.dataset.name === group.name);
  });
  document.querySelectorAll('.user-item').forEach(el => el.classList.remove('active'));

  // Render previous messages for this group from cache
  renderMessagesForActiveChat();

  // Reset typing indicator display and local typing state
  typingIndicator.classList.add('hidden');
  if (isTyping) {
    clearTimeout(typingTimeout);
    stopTyping();
  }
  clearPendingAttachment();

  messageInput.focus();
}


// ==============================================================================
// ISSUE #8: FILE & IMAGE ATTACHMENT SELECTION, VALIDATION & PREVIEW
// ==============================================================================
function formatFileSize(bytes) {
  if (typeof bytes !== 'number' || Number.isNaN(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function clearPendingAttachment() {
  pendingAttachment = null;
  fileInput.value = '';
  attachmentPreview.classList.add('hidden');
  previewThumb.classList.add('hidden');
  previewThumb.src = '';
  previewFileIcon.classList.add('hidden');
  previewFileName.textContent = '';
  previewFileSize.textContent = '';
}

attachBtn.addEventListener('click', () => {
  if (!activeTargetUser && !activeGroup) return;
  fileInput.click();
});

removeAttachmentBtn.addEventListener('click', () => {
  clearPendingAttachment();
});

fileInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;

  // Enforce 5MB file size limit on the client before Base64 conversion
  if (file.size > MAX_FILE_SIZE) {
    alert(`File "${file.name}" is too large (${formatFileSize(file.size)}). Maximum allowed size is 5 MB.`);
    fileInput.value = '';
    return;
  }

  const reader = new FileReader();
  reader.onload = () => {
    const fileData = reader.result;
    const isImage = file.type && file.type.startsWith('image/');

    pendingAttachment = {
      type: isImage ? 'image' : 'file',
      fileData,
      fileName: file.name,
      fileSize: file.size,
      mimeType: file.type || 'application/octet-stream'
    };

    // Update pending attachment preview bar
    previewFileName.textContent = file.name;
    previewFileSize.textContent = formatFileSize(file.size);

    if (isImage) {
      previewThumb.src = fileData;
      previewThumb.classList.remove('hidden');
      previewFileIcon.classList.add('hidden');
    } else {
      previewThumb.src = '';
      previewThumb.classList.add('hidden');
      previewFileIcon.classList.remove('hidden');
    }

    attachmentPreview.classList.remove('hidden');
    messageInput.focus();
  };

  reader.onerror = () => {
    alert('Failed to read the selected file. Please try again.');
    clearPendingAttachment();
  };

  reader.readAsDataURL(file);
});

// Lightbox controls for viewing inline images full-size
function openImageLightbox(src, fileName) {
  lightboxImg.src = src;
  lightboxFilename.textContent = fileName || 'image';
  lightboxDownload.href = src;
  lightboxDownload.download = fileName || 'image';
  imageLightbox.classList.remove('hidden');
}

function closeImageLightbox() {
  imageLightbox.classList.add('hidden');
  lightboxImg.src = '';
}

lightboxCloseBtn.addEventListener('click', closeImageLightbox);
imageLightbox.addEventListener('click', (e) => {
  if (e.target === imageLightbox) {
    closeImageLightbox();
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !imageLightbox.classList.contains('hidden')) {
    closeImageLightbox();
  }
});


// ==============================================================================
// ISSUE #3 (R6, R7), ISSUE #5 (R11) & ISSUE #8: SEND MESSAGE (TEXT OR MEDIA)
// ==============================================================================
messageForm.addEventListener('submit', (e) => {
  e.preventDefault();

  const text = messageInput.value.trim();
  const attachment = pendingAttachment;
  if (!text && !attachment) return;

  const mediaPayload = attachment
    ? {
        type: attachment.type,
        fileData: attachment.fileData,
        fileName: attachment.fileName,
        fileSize: attachment.fileSize,
        mimeType: attachment.mimeType
      }
    : { type: 'text' };

  if (activeTargetUser) {
    // R7 & Issue #8: 1-on-1 Private Message (Text / Image / File)
    socket.emit('send_private_message', {
      targetUsername: activeTargetUser,
      message: text,
      ...mediaPayload
    }, (ack) => {
      if (ack?.success) {
        console.log(`[Message Delivered to Server for ${activeTargetUser}]`);
      } else if (ack?.message) {
        alert(ack.message);
      }
    });
  } else if (activeGroup) {
    // R11 & Issue #8: Group Message (Text / Image / File)
    socket.emit('send_group_message', {
      groupName: activeGroup.name,
      message: text,
      ...mediaPayload
    }, (ack) => {
      if (ack?.success) {
        console.log(`[Group Message Delivered to Server for ${activeGroup.name}]`);
      } else {
        alert(ack?.message || 'Failed to send group message.');
      }
    });
  }

  // Clear input box, pending attachment, and maintain focus
  messageInput.value = '';
  clearPendingAttachment();
  messageInput.focus();

  // Issue #7: Clear typing indicator immediately upon message send
  clearTimeout(typingTimeout);
  stopTyping();
});


// ==============================================================================
// ISSUE #7: REAL-TIME TYPING INDICATORS & 1.5s DEBOUNCE
// ==============================================================================
function stopTyping() {
  if (isTyping) {
    isTyping = false;
    socket.emit('typing_stop', {
      targetUsername: activeTargetUser,
      groupName: activeGroup?.name
    });
  }
}

// Detect keystrokes with 1.5s debounce
messageInput.addEventListener('input', () => {
  const text = messageInput.value;

  // Clear typing state immediately if user deletes all text
  if (text.length === 0) {
    clearTimeout(typingTimeout);
    stopTyping();
    return;
  }

  // Emit typing_start once when typing begins
  if (!isTyping) {
    isTyping = true;
    socket.emit('typing_start', {
      targetUsername: activeTargetUser,
      groupName: activeGroup?.name
    });
  }

  // 1.5s Debounce before emitting typing_stop
  clearTimeout(typingTimeout);
  typingTimeout = setTimeout(() => {
    stopTyping();
  }, 1500);
});

// Socket listeners for incoming typing states from peers in active room
socket.on('user_typing_start', ({ sender, targetUsername, groupName }) => {
  if ((activeTargetUser && activeTargetUser === sender) || 
      (activeGroup && activeGroup.name === groupName)) {
    typingText.textContent = `${sender} is typing`;
    typingIndicator.classList.remove('hidden');
  }
});

socket.on('user_typing_stop', ({ sender, targetUsername, groupName }) => {
  if ((activeTargetUser && activeTargetUser === sender) || 
      (activeGroup && activeGroup.name === groupName)) {
    typingIndicator.classList.add('hidden');
  }
});


// ==============================================================================
// ISSUE #3 (R7) & ISSUE #8: RECEIVE PRIVATE MESSAGE & ISOLATED CHAT BUBBLE RENDERING
// ==============================================================================
socket.on('receive_private_message', (payload) => {
  const { sender, receiver, data, timestamp, promptSender, type, fileData, fileName, fileSize, mimeType } = payload;
  const messageText = data || ''; // Payload from server carries message in .data
  const media = (type === 'image' || type === 'file')
    ? { type, fileData, fileName, fileSize, mimeType }
    : null;

  // Determine which peer this conversation belongs to
  let conversationPartner;
  if (sender === 'Gemini AI') {
    conversationPartner = (currentUser === promptSender) ? receiver : promptSender;
  } else {
    conversationPartner = (sender === currentUser) ? receiver : sender;
  }

  const formattedTime = timestamp || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // Persist message in local in-memory history cache
  if (!chatHistories.has(conversationPartner)) {
    chatHistories.set(conversationPartner, []);
  }
  chatHistories.get(conversationPartner).push({
    sender,
    text: messageText,
    media,
    timestamp: formattedTime,
    isGroup: false
  });

  // If the user currently has this conversation open, append bubble immediately
  if (conversationPartner === activeTargetUser) {
    appendMessageBubble(sender, messageText, formattedTime, false, media);
  }
});


// ==============================================================================
// ISSUE #5 (R11) & ISSUE #8: RECEIVE GROUP MESSAGE & ISOLATED CHAT BUBBLE RENDERING
// ==============================================================================
socket.on('receive_group_message', (payload) => {
  const { sender, data, timestamp, groupName, type, fileData, fileName, fileSize, mimeType } = payload;
  const targetKey = groupName || activeGroup?.name;

  if (!targetKey) return;

  const messageText = data || '';
  const media = (type === 'image' || type === 'file')
    ? { type, fileData, fileName, fileSize, mimeType }
    : null;
  const formattedTime = timestamp || new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // 1. Persist message in local in-memory history cache
  if (!chatHistories.has(targetKey)) {
    chatHistories.set(targetKey, []);
  }
  chatHistories.get(targetKey).push({
    sender,
    text: messageText,
    media,
    timestamp: formattedTime,
    isGroup: true
  });

  // 2. If the user currently has this group open, append bubble immediately
  if (activeGroup && activeGroup.name === targetKey) {
    appendMessageBubble(sender, messageText, formattedTime, true, media);
  }
});


// Render all cached messages when switching to a room
function renderMessagesForActiveChat() {
  messageFeed.innerHTML = '';
  const currentKey = activeTargetUser || activeGroup?.name;
  if (!currentKey) return;

  const history = chatHistories.get(currentKey) || [];
  const isGroup = !!activeGroup;

  history.forEach((msg) => {
    appendMessageBubble(msg.sender, msg.text, msg.timestamp, isGroup, msg.media || null);
  });
}

// Helper: Injects a styled message bubble (text, inline image, or file card) into the scrolling feed
function appendMessageBubble(sender, text, timestamp, isGroup = false, media = null) {
  const isMe = sender === currentUser;
  const msgEl = document.createElement('div');
  const isAI = sender === 'Gemini AI';

  // R6: 'my-message' aligns right (Indigo), 'other-message' aligns left (Slate)
  msgEl.className = `message ${isMe ? 'my-message' : 'other-message'}`;

  const bubbleEl = document.createElement('div');
  bubbleEl.className = 'bubble';

  // For group messages or AI replies from other members, display sender tag
  if ((isGroup || isAI) && !isMe) {
    const senderTag = document.createElement('span');
    senderTag.className = 'sender-tag';
    senderTag.textContent = sender;
    bubbleEl.appendChild(senderTag);
  }

  // Issue #8: Render inline image preview or downloadable file card safely via DOM properties
  if (media && media.type === 'image' && typeof media.fileData === 'string' && media.fileData.startsWith('data:image/')) {
    const wrapper = document.createElement('div');
    wrapper.className = 'media-image-wrapper';

    const img = document.createElement('img');
    img.className = 'chat-image';
    img.src = media.fileData;
    img.alt = media.fileName || 'Shared image';
    img.title = 'Click to view full size';
    img.addEventListener('click', () => openImageLightbox(media.fileData, media.fileName));
    wrapper.appendChild(img);

    const metaRow = document.createElement('div');
    metaRow.className = 'image-meta-row';

    const nameSpan = document.createElement('span');
    nameSpan.textContent = `${media.fileName || 'image'}${media.fileSize ? ` (${formatFileSize(media.fileSize)})` : ''}`;
    metaRow.appendChild(nameSpan);

    const dlLink = document.createElement('a');
    dlLink.className = 'image-download-link';
    dlLink.href = media.fileData;
    dlLink.download = media.fileName || 'image';
    dlLink.textContent = 'Download';
    metaRow.appendChild(dlLink);

    wrapper.appendChild(metaRow);
    bubbleEl.appendChild(wrapper);
  } else if (media && media.type === 'file' && typeof media.fileData === 'string' && media.fileData.startsWith('data:')) {
    const fileCard = document.createElement('div');
    fileCard.className = 'file-card';

    const icon = document.createElement('span');
    icon.className = 'file-card-icon';
    icon.textContent = '📄';
    fileCard.appendChild(icon);

    const details = document.createElement('div');
    details.className = 'file-card-details';

    const nameEl = document.createElement('span');
    nameEl.className = 'file-card-name';
    nameEl.textContent = media.fileName || 'Attachment';
    nameEl.title = media.fileName || 'Attachment';
    details.appendChild(nameEl);

    if (media.fileSize) {
      const sizeEl = document.createElement('span');
      sizeEl.className = 'file-card-size';
      sizeEl.textContent = formatFileSize(media.fileSize);
      details.appendChild(sizeEl);
    }
    fileCard.appendChild(details);

    const dlBtn = document.createElement('a');
    dlBtn.className = 'file-download-btn';
    dlBtn.href = media.fileData;
    dlBtn.download = media.fileName || 'download';
    dlBtn.textContent = '⬇ Download';
    fileCard.appendChild(dlBtn);

    bubbleEl.appendChild(fileCard);
  }

  // Render text message or caption if provided
  if (text) {
    const textEl = document.createElement('div');
    if (media) textEl.className = 'media-caption';
    textEl.textContent = text;
    bubbleEl.appendChild(textEl);
  }

  msgEl.appendChild(bubbleEl);

  const metaEl = document.createElement('span');
  metaEl.className = 'message-meta';
  metaEl.textContent = timestamp || '';
  msgEl.appendChild(metaEl);

  messageFeed.appendChild(msgEl);

  // Auto-scroll to latest message at the bottom
  messageFeed.scrollTop = messageFeed.scrollHeight;
}

// XSS Protection Helper: Sanitize text before rendering into innerHTML
function escapeHtml(str) {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}


// ==============================================================================
// SESSION LOGOUT & CLEANUP
// ==============================================================================
logoutBtn.addEventListener('click', () => {
  // Disconnect socket from server
  socket.disconnect();
  socket.connect(); // Establish fresh socket ready for next connection

  // Reset all application state
  currentUser = null;
  activeTargetUser = null;
  activeGroup = null;
  chatHistories.clear();
  clearPendingAttachment();
  closeImageLightbox();
  usernameInput.value = '';
  loginError.classList.add('hidden');

  // Reset UI back to login screen
  activeChat.classList.add('hidden');
  emptyState.classList.remove('hidden');
  messageFeed.innerHTML = '';
  groupListEl.innerHTML = '';
  chatDashboard.classList.add('hidden');
  loginScreen.classList.remove('hidden');
});
