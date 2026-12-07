# Project Task Tracking Roadmap

Track your progress for the **Simple Chat Application** project.

---

### Phase 1: Core Networking & Architecture
- [ ] **Issue #1:** [Setup System Architecture & Network Protocol Documentation](https://github.com/pedigree-pp/SimpleChatApplication/issues/1)
  - [ ] Multi-client setup (at least 2 clients on separate physical computers / networks).
  - [ ] All message communication implemented using Socket programming.
  - [ ] Document network protocols: TCP (Transport) and HTTP Upgrade to WebSockets RFC 6455 (Application).

---

### Phase 2: User Identity & Group Messaging
- [x] **Issue #2:** [Implement Unique Username Registration & Active User Directory](https://github.com/pedigree-pp/SimpleChatApplication/issues/2)
  - [x] Unique username check with rejection on duplicate.
  - [x] Live directory of all connected clients (including self `(You)`).
- [x] **Issue #3:** [Implement 1-on-1 Private Messaging & Dedicated Chat Rooms](https://github.com/pedigree-pp/SimpleChatApplication/issues/3)
  - [x] Dedicated chat room for 1-on-1 private messaging.
  - [x] Split-pane UI with active chat box and scrolling message window.
  - [x] Isolated direct text messages visible only to sender and receiver.
- [x] **Issue #4:** [Implement Group Chat Creation & Public Room Registry](https://github.com/pedigree-pp/SimpleChatApplication/issues/4)
  - [x] Create group chat (creator is initially sole member).
  - [x] Broadcast public group list with member names/counts.
- [x] **Issue #5:** [Implement Opt-in Group Join & Isolated Member Broadcasts](https://github.com/pedigree-pp/SimpleChatApplication/issues/5)
  - [x] Manual opt-in join button (never auto-added by creator).
  - [x] Broadcast messages strictly to group members.

---

### Phase 3: Special Features & Production Deployment
- [x] **Issue #6:** [Add Dual-Mode AI Assistant (@ai Chatbot & Room Catch-Up Summary)](https://github.com/pedigree-pp/Simple_Chat_Application/issues/6)
  - [x] `@ai <prompt>` in-room chatbot response using Gemini Flash.
- [x] **Issue #7:** [Add Real-Time Typing Indicators & Online Presence](https://github.com/pedigree-pp/Simple_Chat_Application/issues/7)
  - [x] Debounced `typing_start` / `typing_stop` socket events.
  - [x] "User is typing..." subtle animated dots in the active chat header.
- [x] **Issue #8:** [Add Inline File & Image Sharing Support](https://github.com/pedigree-pp/Simple_Chat_Application/issues/8)
  - [x] File attachment picker supporting images and documents (< 5MB).
  - [x] Base64 streaming and inline preview / download rendering in the message feed.
- [x] **Issue #9:** [Deploy Full-Stack Application to Cloud (Render & Vercel)](https://github.com/pedigree-pp/Simple_Chat_Application/issues/9)
  - [x] Deploy Express + Socket.IO server on Render over `wss://` (`https://simple-chat-application-server-re9q.onrender.com`).
  - [x] Deploy frontend on Vercel (`https://simple-chat-application-server.vercel.app/`).
  - [x] Ready for live demo over 2 distinct networks (e.g. Wi-Fi + Mobile Hotspot).

---

### Phase 4: Final Evaluation & Defense
- [ ] **Issue #10:** [Prepare Implementation Presentation Slides & Demo Rehearsal](https://github.com/pedigree-pp/SimpleChatApplication/issues/10)
  - [ ] Create "Implementation Explanation" presentation slides.
  - [ ] Dry-run all rubric criteria before evaluation.
