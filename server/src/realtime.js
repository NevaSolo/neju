let ioInstance = null;

export function setIo(io) {
  ioInstance = io;
}

export function emitToConversation(conversationId, event, payload) {
  ioInstance?.to(`conv:${conversationId}`).emit(event, payload);
}

export function emitToUser(userId, event, payload) {
  ioInstance?.to(`user:${userId}`).emit(event, payload);
}
