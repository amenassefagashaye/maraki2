import { WebSocket } from "./deps.ts";
import { Admin, GameState } from "./types.ts";

export class AdminManager {
  private admins: Map<string, Admin> = new Map();
  private readonly ADMIN_PASSWORD = "asse2123";
  
  // Authenticate admin
  authenticate(socket: WebSocket, password: string): boolean {
    if (password === this.ADMIN_PASSWORD) {
      const adminId = crypto.randomUUID();
      this.admins.set(adminId, {
        id: adminId,
        socket,
        authenticated: true,
        joinedAt: new Date()
      });
      
      socket.send(JSON.stringify({
        type: 'auth_success',
        message: 'Authentication successful'
      }));
      
      return true;
    } else {
      socket.send(JSON.stringify({
        type: 'auth_failed',
        message: 'Invalid password'
      }));
      return false;
    }
  }
  
  // Get admin by ID
  getAdmin(id: string): Admin | undefined {
    return this.admins.get(id);
  }
  
  // Get admin by socket
  getAdminBySocket(socket: WebSocket): Admin | undefined {
    for (const admin of this.admins.values()) {
      if (admin.socket === socket) {
        return admin;
      }
    }
    return undefined;
  }
  
  // Remove admin
  removeAdmin(socket: WebSocket) {
    for (const [id, admin] of this.admins.entries()) {
      if (admin.socket === socket) {
        this.admins.delete(id);
        break;
      }
    }
  }
  
  // Broadcast to all admins
  broadcastToAdmins(message: any) {
    const messageStr = JSON.stringify(message);
    for (const admin of this.admins.values()) {
      if (admin.authenticated && admin.socket.readyState === 1) {
        try {
          admin.socket.send(messageStr);
        } catch (error) {
          console.error('Error sending to admin:', error);
        }
      }
    }
  }
  
  // Send game state to admins
  sendGameState(gameState: GameState) {
    this.broadcastToAdmins({
      type: 'game_state',
      state: {
        gameActive: gameState.gameActive,
        calledNumbers: gameState.calledNumbers,
        currentNumber: gameState.currentNumber,
        currentNumberDisplay: gameState.currentNumberDisplay,
        totalPrizes: gameState.totalPrizes,
        playerCount: gameState.players.length,
        activePlayerCount: gameState.players.filter(p => p.active).length
      }
    });
  }
  
  // Send players update to admins
  sendPlayersUpdate(players: any[]) {
    this.broadcastToAdmins({
      type: 'players_update',
      players: players.map(player => ({
        id: player.id,
        name: player.name,
        phone: player.phone,
        gameType: player.gameType,
        stake: player.stake,
        active: player.active,
        won: player.won,
        prize: player.prize || 0,
        joinedAt: player.joinedAt
      }))
    });
  }
  
  // Clean up inactive admins
  cleanup() {
    const now = new Date();
    for (const [id, admin] of this.admins.entries()) {
      const inactiveTime = now.getTime() - admin.joinedAt.getTime();
      if (inactiveTime > 3600000) { // 1 hour
        this.admins.delete(id);
      }
    }
  }
}