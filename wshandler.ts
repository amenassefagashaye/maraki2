import { 
  WebSocket, 
  isWebSocketCloseEvent,
  isWebSocketPingEvent 
} from "./deps.ts";
import { GameLogic } from "./gameLogic.ts";
import { AdminManager } from "./admin.ts";
import { Player, Message } from "./types.ts";

export class WebSocketHandler {
  private players: Map<string, Player> = new Map();
  private gameLogic: GameLogic;
  private adminManager: AdminManager;
  private autoCallInterval: number | null = null;
  
  constructor() {
    this.gameLogic = new GameLogic();
    this.adminManager = new AdminManager();
  }
  
  // Handle new WebSocket connection
  async handleConnection(socket: WebSocket, request: Request) {
    const url = new URL(request.url);
    const isAdmin = url.searchParams.get('admin') === 'true';
    
    try {
      for await (const event of socket) {
        if (typeof event === 'string') {
          await this.handleMessage(socket, event, isAdmin);
        } else if (isWebSocketCloseEvent(event)) {
          this.handleDisconnect(socket, isAdmin);
          break;
        } else if (isWebSocketPingEvent(event)) {
          // Handle ping
          continue;
        }
      }
    } catch (error) {
      console.error('WebSocket error:', error);
      this.handleDisconnect(socket, isAdmin);
    }
  }
  
  // Handle incoming messages
  private async handleMessage(socket: WebSocket, message: string, isAdmin: boolean) {
    try {
      const data: Message = JSON.parse(message);
      
      if (isAdmin) {
        await this.handleAdminMessage(socket, data);
      } else {
        await this.handlePlayerMessage(socket, data);
      }
    } catch (error) {
      console.error('Error parsing message:', error);
      socket.send(JSON.stringify({
        type: 'error',
        message: 'Invalid message format'
      }));
    }
  }
  
  // Handle admin messages
  private async handleAdminMessage(socket: WebSocket, data: Message) {
    const admin = this.adminManager.getAdminBySocket(socket);
    
    if (!admin && data.type !== 'admin_auth') {
      socket.send(JSON.stringify({
        type: 'error',
        message: 'Authentication required'
      }));
      return;
    }
    
    switch (data.type) {
      case 'admin_auth':
        this.adminManager.authenticate(socket, data.password);
        break;
        
      case 'start_game':
        if (admin?.authenticated) {
          this.startGame();
        }
        break;
        
      case 'stop_game':
        if (admin?.authenticated) {
          this.stopGame();
        }
        break;
        
      case 'call_number':
        if (admin?.authenticated) {
          this.callNumber();
        }
        break;
        
      case 'reset_game':
        if (admin?.authenticated) {
          this.resetGame();
        }
        break;
        
      case 'broadcast':
        if (admin?.authenticated && data.message) {
          this.broadcastMessage(data.message);
        }
        break;
        
      case 'message_player':
        if (admin?.authenticated && data.playerId && data.message) {
          this.sendMessageToPlayer(data.playerId, data.message);
        }
        break;
        
      case 'remove_player':
        if (admin?.authenticated && data.playerId) {
          this.removePlayer(data.playerId);
        }
        break;
        
      case 'get_state':
        if (admin?.authenticated) {
          this.sendGameStateToAdmin(socket);
        }
        break;
    }
  }
  
  // Handle player messages
  private async handlePlayerMessage(socket: WebSocket, data: Message) {
    switch (data.type) {
      case 'register':
        await this.registerPlayer(socket, data);
        break;
        
      case 'reconnect':
        await this.reconnectPlayer(socket, data.playerId);
        break;
        
      case 'mark_number':
        await this.markNumber(data.playerId, data.number);
        break;
        
      case 'claim_win':
        await this.checkWin(data.playerId, data.pattern);
        break;
        
      case 'ping':
        this.updatePlayerPing(data.playerId);
        socket.send(JSON.stringify({ type: 'pong' }));
        break;
    }
  }
  
  // Register new player
  private async registerPlayer(socket: WebSocket, data: any) {
    const playerId = crypto.randomUUID();
    const boardNumbers = this.gameLogic.generateBoardNumbers(data.gameType, data.boardId);
    
    const player: Player = {
      id: playerId,
      name: data.name,
      phone: data.phone,
      gameType: data.gameType,
      stake: data.stake,
      boardId: data.boardId,
      boardNumbers,
      markedNumbers: new Set(),
      payment: data.payment,
      won: false,
      prize: 0,
      active: true,
      socket,
      joinedAt: new Date(),
      lastPing: new Date()
    };
    
    this.players.set(playerId, player);
    
    // Send welcome message
    socket.send(JSON.stringify({
      type: 'welcome',
      playerId,
      gameState: this.gameLogic.getState()
    }));
    
    // Notify admin
    this.adminManager.sendPlayersUpdate(Array.from(this.players.values()));
    
    console.log(`Player registered: ${data.name} (${playerId})`);
  }
  
  // Reconnect player
  private async reconnectPlayer(socket: WebSocket, playerId: string) {
    const player = this.players.get(playerId);
    if (player) {
      player.socket = socket;
      player.active = true;
      player.lastPing = new Date();
      
      socket.send(JSON.stringify({
        type: 'welcome',
        playerId,
        gameState: this.gameLogic.getState()
      }));
      
      console.log(`Player reconnected: ${player.name} (${playerId})`);
    }
  }
  
  // Mark number for player
  private async markNumber(playerId: string, number: number) {
    const player = this.players.get(playerId);
    if (player) {
      player.markedNumbers.add(number);
    }
  }
  
  // Check if player has won
  private async checkWin(playerId: string, pattern: string) {
    const player = this.players.get(playerId);
    if (!player || player.won) return;
    
    const gameState = this.gameLogic.getState();
    if (!gameState.gameActive) return;
    
    const winCheck = this.gameLogic.checkWin(player, player.gameType);
    if (winCheck.won) {
      player.won = true;
      player.prize = this.gameLogic.calculatePrize(player.stake, this.players.size);
      
      // Update game state
      const state = this.gameLogic.getState();
      state.totalPrizes += player.prize;
      this.gameLogic.setState(state);
      
      // Broadcast winner
      this.broadcastWinner(player.name, winCheck.pattern, player.prize);
      
      // Notify admin
      this.adminManager.broadcastToAdmins({
        type: 'winner',
        winnerName: player.name,
        pattern: winCheck.pattern,
        amount: player.prize
      });
      
      console.log(`Winner: ${player.name} won ${player.prize} with pattern ${winCheck.pattern}`);
    }
  }
  
  // Start game
  private startGame() {
    const state = this.gameLogic.getState();
    state.gameActive = true;
    state.startedAt = new Date();
    this.gameLogic.setState(state);
    
    // Start auto-calling numbers
    this.startAutoCall();
    
    // Broadcast game started
    this.broadcastToPlayers({
      type: 'game_started',
      message: 'Game started!'
    });
    
    // Notify admin
    this.adminManager.sendGameState(state);
    
    console.log('Game started');
  }
  
  // Stop game
  private stopGame() {
    const state = this.gameLogic.getState();
    state.gameActive = false;
    this.gameLogic.setState(state);
    
    // Stop auto-calling
    this.stopAutoCall();
    
    // Broadcast game stopped
    this.broadcastToPlayers({
      type: 'game_stopped',
      message: 'Game stopped'
    });
    
    // Notify admin
    this.adminManager.sendGameState(state);
    
    console.log('Game stopped');
  }
  
  // Call a number
  private callNumber() {
    const state = this.gameLogic.getState();
    if (!state.gameActive) return;
    
    const result = this.gameLogic.callNumber(state.gameType);
    state.calledNumbers = this.gameLogic.getState().calledNumbers;
    state.currentNumber = result.number;
    state.currentNumberDisplay = result.display;
    this.gameLogic.setState(state);
    
    // Broadcast called number
    this.broadcastToPlayers({
      type: 'number_called',
      number: result.number,
      display: result.display
    });
    
    // Notify admin
    this.adminManager.broadcastToAdmins({
      type: 'number_called',
      number: result.number,
      display: result.display
    });
    
    console.log(`Number called: ${result.display}`);
  }
  
  // Reset game
  private resetGame() {
    // Clear players
    this.players.clear();
    
    // Reset game logic
    this.gameLogic = new GameLogic();
    
    // Stop auto-call
    this.stopAutoCall();
    
    // Notify admin
    this.adminManager.sendGameState(this.gameLogic.getState());
    this.adminManager.sendPlayersUpdate([]);
    
    console.log('Game reset');
  }
  
  // Broadcast message to all players
  private broadcastMessage(message: string) {
    this.broadcastToPlayers({
      type: 'broadcast',
      message
    });
    
    console.log(`Broadcast: ${message}`);
  }
  
  // Send message to specific player
  private sendMessageToPlayer(playerId: string, message: string) {
    const player = this.players.get(playerId);
    if (player && player.socket.readyState === 1) {
      player.socket.send(JSON.stringify({
        type: 'message',
        message
      }));
    }
  }
  
  // Remove player
  private removePlayer(playerId: string) {
    this.players.delete(playerId);
    this.adminManager.sendPlayersUpdate(Array.from(this.players.values()));
  }
  
  // Broadcast winner
  private broadcastWinner(winnerName: string, pattern: string, amount: number) {
    this.broadcastToPlayers({
      type: 'winner',
      winnerName,
      pattern,
      amount
    });
  }
  
  // Broadcast to all players
  private broadcastToPlayers(message: any) {
    const messageStr = JSON.stringify(message);
    for (const player of this.players.values()) {
      if (player.active && player.socket.readyState === 1) {
        try {
          player.socket.send(messageStr);
        } catch (error) {
          console.error('Error sending to player:', error);
        }
      }
    }
  }
  
  // Send game state to admin
  private sendGameStateToAdmin(socket: WebSocket) {
    const state = this.gameLogic.getState();
    socket.send(JSON.stringify({
      type: 'game_state',
      state: {
        gameActive: state.gameActive,
        calledNumbers: state.calledNumbers,
        currentNumber: state.currentNumber,
        currentNumberDisplay: state.currentNumberDisplay,
        totalPrizes: state.totalPrizes
      }
    }));
  }
  
  // Update player ping time
  private updatePlayerPing(playerId: string) {
    const player = this.players.get(playerId);
    if (player) {
      player.lastPing = new Date();
    }
  }
  
  // Start auto-calling numbers
  private startAutoCall() {
    if (this.autoCallInterval) {
      clearInterval(this.autoCallInterval);
    }
    
    this.autoCallInterval = setInterval(() => {
      this.callNumber();
    }, 7000); // Call every 7 seconds
  }
  
  // Stop auto-calling
  private stopAutoCall() {
    if (this.autoCallInterval) {
      clearInterval(this.autoCallInterval);
      this.autoCallInterval = null;
    }
  }
  
  // Handle disconnect
  private handleDisconnect(socket: WebSocket, isAdmin: boolean) {
    if (isAdmin) {
      this.adminManager.removeAdmin(socket);
      console.log('Admin disconnected');
    } else {
      // Mark player as inactive
      for (const player of this.players.values()) {
        if (player.socket === socket) {
          player.active = false;
          console.log(`Player disconnected: ${player.name}`);
          break;
        }
      }
    }
  }
  
  // Cleanup inactive players
  cleanupInactivePlayers() {
    const now = new Date();
    for (const [id, player] of this.players.entries()) {
      const inactiveTime = now.getTime() - player.lastPing.getTime();
      if (inactiveTime > 300000) { // 5 minutes
        this.players.delete(id);
        console.log(`Removed inactive player: ${player.name}`);
      }
    }
    
    // Update admin
    this.adminManager.sendPlayersUpdate(Array.from(this.players.values()));
  }
}