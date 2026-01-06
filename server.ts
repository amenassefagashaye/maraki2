import { serve } from "https://deno.land/std@0.200.0/http/server.ts";
import { acceptWebSocket, isWebSocketCloseEvent, isWebSocketPingEvent } from "https://deno.land/std@0.200.0/ws/mod.ts";

// Game State Interfaces
interface Player {
  id: string;
  name: string;
  phone: string;
  gameType: string;
  stake: number;
  boardId: number;
  boardNumbers: number[];
  markedNumbers: Set<number>;
  payment: number;
  won: boolean;
  prize: number;
  active: boolean;
  socket: WebSocket;
  joinedAt: Date;
  lastPing: Date;
}

interface Admin {
  id: string;
  socket: WebSocket;
  authenticated: boolean;
  joinedAt: Date;
}

interface GameState {
  gameActive: boolean;
  gameType: string;
  calledNumbers: number[];
  currentNumber: number | null;
  currentNumberDisplay: string;
  players: Map<string, Player>;
  admins: Map<string, Admin>;
  totalPrizes: number;
  autoCallInterval: number | null;
  startedAt: Date | null;
}

// Board Configurations
const BOARD_CONFIGS = {
  '75ball': { range: 75, columns: 5, rows: 5 },
  '90ball': { range: 90, columns: 9, rows: 3 },
  '30ball': { range: 30, columns: 3, rows: 3 },
  '50ball': { range: 50, columns: 5, rows: 5 },
  'pattern': { range: 75, columns: 5, rows: 5 },
  'coverall': { range: 90, columns: 9, rows: 5 }
};

// Admin Password
const ADMIN_PASSWORD = "asse2123";

// Game State
let gameState: GameState = {
  gameActive: false,
  gameType: '75ball',
  calledNumbers: [],
  currentNumber: null,
  currentNumberDisplay: '',
  players: new Map(),
  admins: new Map(),
  totalPrizes: 0,
  autoCallInterval: null,
  startedAt: null
};

// Generate unique ID
function generateId(): string {
  return crypto.randomUUID();
}

// Calculate potential win
function calculatePrize(stake: number, playerCount: number): number {
  const serviceCharge = 0.03;
  const prizePool = stake * playerCount * 0.8;
  const prize = prizePool * (1 - serviceCharge);
  return Math.floor(prize);
}

// Generate board numbers
function generateBoardNumbers(gameType: string, boardId: number): number[] {
  const config = BOARD_CONFIGS[gameType as keyof typeof BOARD_CONFIGS];
  if (!config) return [];
  
  const numbers: number[] = [];
  
  switch(gameType) {
    case '75ball':
    case '50ball':
    case 'pattern':
      // 5x5 board with columns
      const columnRanges = gameType === '75ball' || gameType === 'pattern' 
        ? [[1,15], [16,30], [31,45], [46,60], [61,75]]
        : [[1,10], [11,20], [21,30], [31,40], [41,50]];
      
      for (let col = 0; col < 5; col++) {
        const [min, max] = columnRanges[col];
        const colNumbers: number[] = [];
        while (colNumbers.length < 5) {
          const num = Math.floor(Math.random() * (max - min + 1)) + min;
          if (!colNumbers.includes(num)) {
            colNumbers.push(num);
          }
        }
        colNumbers.sort((a, b) => a - b);
        numbers.push(...colNumbers);
      }
      break;
      
    case '90ball':
      // 9x3 board with column ranges
      const colRanges90 = [
        [1, 9], [10, 19], [20, 29], [30, 39], [40, 49],
        [50, 59], [60, 69], [70, 79], [80, 90]
      ];
      
      const board90 = Array(3).fill(0).map(() => Array(9).fill(0));
      
      for (let col = 0; col < 9; col++) {
        const [min, max] = colRanges90[col];
        const numCount = Math.floor(Math.random() * 3) + 1;
        const colNumbers: number[] = [];
        
        while (colNumbers.length < numCount) {
          const num = Math.floor(Math.random() * (max - min + 1)) + min;
          if (!colNumbers.includes(num)) {
            colNumbers.push(num);
          }
        }
        
        colNumbers.sort((a, b) => a - b);
        const rows = [0, 1, 2].sort(() => Math.random() - 0.5).slice(0, numCount);
        
        for (let i = 0; i < numCount; i++) {
          board90[rows[i]][col] = colNumbers[i];
        }
      }
      
      // Flatten board
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 9; col++) {
          numbers.push(board90[row][col]);
        }
      }
      break;
      
    case '30ball':
      // 3x3 board
      const allNumbers30 = Array.from({length: 30}, (_, i) => i + 1);
      const shuffled30 = [...allNumbers30].sort(() => Math.random() - 0.5);
      numbers.push(...shuffled30.slice(0, 9));
      break;
      
    case 'coverall':
      // 9x5 board (45 numbers)
      const allNumbers90 = Array.from({length: 90}, (_, i) => i + 1);
      const shuffled90 = [...allNumbers90].sort(() => Math.random() - 0.5);
      numbers.push(...shuffled90.slice(0, 45));
      break;
  }
  
  return numbers;
}

// Call a new number
function callNumber(): { number: number; display: string } {
  if (!gameState.gameActive) {
    return { number: 0, display: '' };
  }
  
  const config = BOARD_CONFIGS[gameState.gameType as keyof typeof BOARD_CONFIGS];
  if (!config) {
    return { number: 0, display: '' };
  }
  
  let number: number;
  do {
    number = Math.floor(Math.random() * config.range) + 1;
  } while (gameState.calledNumbers.includes(number) && gameState.calledNumbers.length < config.range);
  
  gameState.calledNumbers.push(number);
  gameState.currentNumber = number;
  
  let display = number.toString();
  if (['75ball', '50ball', 'pattern'].includes(gameState.gameType)) {
    const letters = 'BINGO';
    const columnSize = gameState.gameType === '75ball' || gameState.gameType === 'pattern' ? 15 : 10;
    const columnIndex = Math.floor((number - 1) / columnSize);
    const letter = letters[Math.min(columnIndex, 4)];
    display = `${letter}-${number}`;
  }
  
  gameState.currentNumberDisplay = display;
  return { number, display };
}

// Check if player has won
function checkWin(player: Player): { won: boolean; pattern: string } {
  const config = BOARD_CONFIGS[player.gameType as keyof typeof BOARD_CONFIGS];
  if (!config) return { won: false, pattern: '' };
  
  const marked = new Set(player.markedNumbers);
  const boardNumbers = player.boardNumbers;
  
  // Add free space for 75-ball and pattern games
  if (['75ball', 'pattern'].includes(player.gameType)) {
    marked.add(0); // Free space at center
  }
  
  // Check different game types
  switch(player.gameType) {
    case '75ball':
    case '50ball':
      return check5x5Win(marked, boardNumbers, player.gameType);
    case '90ball':
      return check90BallWin(marked, boardNumbers);
    case '30ball':
      return check30BallWin(marked, boardNumbers);
    case 'pattern':
      return checkPatternWin(marked, boardNumbers);
    case 'coverall':
      return checkCoverallWin(marked, boardNumbers);
    default:
      return { won: false, pattern: '' };
  }
}

function check5x5Win(marked: Set<number>, boardNumbers: number[], gameType: string) {
  const size = 5;
  
  // Check rows
  for (let row = 0; row < size; row++) {
    let complete = true;
    for (let col = 0; col < size; col++) {
      const index = row * size + col;
      if (row === 2 && col === 2 && gameType === '75ball') continue;
      if (!marked.has(boardNumbers[index])) {
        complete = false;
        break;
      }
    }
    if (complete) return { won: true, pattern: 'row' };
  }
  
  // Check columns
  for (let col = 0; col < size; col++) {
    let complete = true;
    for (let row = 0; row < size; row++) {
      const index = row * size + col;
      if (row === 2 && col === 2 && gameType === '75ball') continue;
      if (!marked.has(boardNumbers[index])) {
        complete = false;
        break;
      }
    }
    if (complete) return { won: true, pattern: 'column' };
  }
  
  // Check diagonals
  let diag1 = true;
  for (let i = 0; i < size; i++) {
    const index = i * size + i;
    if (i === 2 && gameType === '75ball') continue;
    if (!marked.has(boardNumbers[index])) {
      diag1 = false;
      break;
    }
  }
  if (diag1) return { won: true, pattern: 'diagonal' };
  
  let diag2 = true;
  for (let i = 0; i < size; i++) {
    const index = i * size + (size - 1 - i);
    if (i === 2 && gameType === '75ball') continue;
    if (!marked.has(boardNumbers[index])) {
      diag2 = false;
      break;
    }
  }
  if (diag2) return { won: true, pattern: 'diagonal' };
  
  // Check four corners
  const corners = [0, 4, 20, 24];
  if (corners.every(corner => marked.has(boardNumbers[corner]))) {
    return { won: true, pattern: 'four-corners' };
  }
  
  // Check full house
  const allMarked = boardNumbers.every((num, index) => {
    if (index === 12 && gameType === '75ball') return true;
    return marked.has(num);
  });
  if (allMarked) return { won: true, pattern: 'full-house' };
  
  return { won: false, pattern: '' };
}

function check90BallWin(marked: Set<number>, boardNumbers: number[]) {
  const rows = 3;
  const cols = 9;
  let completedRows = 0;
  
  for (let row = 0; row < rows; row++) {
    let rowComplete = true;
    for (let col = 0; col < cols; col++) {
      const index = row * cols + col;
      if (boardNumbers[index] > 0 && !marked.has(boardNumbers[index])) {
        rowComplete = false;
        break;
      }
    }
    if (rowComplete) completedRows++;
  }
  
  if (completedRows === 1) return { won: true, pattern: 'one-line' };
  if (completedRows === 2) return { won: true, pattern: 'two-lines' };
  
  // Check full house
  const allMarked = boardNumbers.every(num => num === 0 || marked.has(num));
  if (allMarked) return { won: true, pattern: 'full-house' };
  
  return { won: false, pattern: '' };
}

function check30BallWin(marked: Set<number>, boardNumbers: number[]) {
  const allMarked = boardNumbers.every(num => marked.has(num));
  if (allMarked) return { won: true, pattern: 'full-house' };
  return { won: false, pattern: '' };
}

function checkPatternWin(marked: Set<number>, boardNumbers: number[]) {
  const patterns = {
    'x-pattern': [0, 4, 6, 8, 12, 16, 18, 20, 24],
    'frame': [0, 1, 2, 3, 4, 5, 9, 10, 14, 15, 19, 20, 21, 22, 23, 24],
    'postage-stamp': [0, 1, 5, 6, 18, 19, 23, 24],
    'small-diamond': [7, 11, 12, 13, 17]
  };
  
  for (const [pattern, indices] of Object.entries(patterns)) {
    if (indices.every(index => 
      index === 12 || marked.has(boardNumbers[index])
    )) {
      return { won: true, pattern };
    }
  }
  
  return { won: false, pattern: '' };
}

function checkCoverallWin(marked: Set<number>, boardNumbers: number[]) {
  const allMarked = boardNumbers.every(num => marked.has(num));
  if (allMarked) return { won: true, pattern: 'full-board' };
  return { won: false, pattern: '' };
}

// Broadcast to all players
function broadcastToPlayers(message: any) {
  const messageStr = JSON.stringify(message);
  for (const player of gameState.players.values()) {
    if (player.active && player.socket.readyState === WebSocket.OPEN) {
      try {
        player.socket.send(messageStr);
      } catch (error) {
        console.error('Error sending to player:', error);
      }
    }
  }
}

// Broadcast to all admins
function broadcastToAdmins(message: any) {
  const messageStr = JSON.stringify(message);
  for (const admin of gameState.admins.values()) {
    if (admin.authenticated && admin.socket.readyState === WebSocket.OPEN) {
      try {
        admin.socket.send(messageStr);
      } catch (error) {
        console.error('Error sending to admin:', error);
      }
    }
  }
}

// Send game state to admins
function sendGameStateToAdmins() {
  const activePlayers = Array.from(gameState.players.values()).filter(p => p.active);
  
  broadcastToAdmins({
    type: 'game_state',
    state: {
      gameActive: gameState.gameActive,
      calledNumbers: gameState.calledNumbers,
      currentNumber: gameState.currentNumber,
      currentNumberDisplay: gameState.currentNumberDisplay,
      totalPrizes: gameState.totalPrizes,
      playerCount: gameState.players.size,
      activePlayerCount: activePlayers.length
    }
  });
  
  // Send players list
  broadcastToAdmins({
    type: 'players_update',
    players: activePlayers.map(player => ({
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

// Start auto-calling numbers
function startAutoCall() {
  if (gameState.autoCallInterval) {
    clearInterval(gameState.autoCallInterval);
  }
  
  gameState.autoCallInterval = setInterval(() => {
    if (gameState.gameActive && gameState.players.size > 0) {
      const result = callNumber();
      
      // Broadcast to players
      broadcastToPlayers({
        type: 'number_called',
        number: result.number,
        display: result.display
      });
      
      // Update admins
      broadcastToAdmins({
        type: 'number_called',
        number: result.number,
        display: result.display
      });
      
      // Check for winners
      checkAllPlayersForWin();
      
      sendGameStateToAdmins();
    }
  }, 7000); // Call every 7 seconds
}

// Stop auto-calling
function stopAutoCall() {
  if (gameState.autoCallInterval) {
    clearInterval(gameState.autoCallInterval);
    gameState.autoCallInterval = null;
  }
}

// Check all players for win
function checkAllPlayersForWin() {
  for (const player of gameState.players.values()) {
    if (player.active && !player.won) {
      const winCheck = checkWin(player);
      if (winCheck.won) {
        player.won = true;
        player.prize = calculatePrize(player.stake, gameState.players.size);
        gameState.totalPrizes += player.prize;
        
        // Broadcast winner
        broadcastToPlayers({
          type: 'winner',
          winnerName: player.name,
          pattern: winCheck.pattern,
          amount: player.prize
        });
        
        broadcastToAdmins({
          type: 'winner',
          winnerName: player.name,
          pattern: winCheck.pattern,
          amount: player.prize
        });
        
        sendGameStateToAdmins();
      }
    }
  }
}

// Clean up inactive players
function cleanupInactivePlayers() {
  const now = new Date();
  for (const [id, player] of gameState.players.entries()) {
    const inactiveTime = now.getTime() - player.lastPing.getTime();
    if (inactiveTime > 300000) { // 5 minutes
      gameState.players.delete(id);
      console.log(`Removed inactive player: ${player.name}`);
    }
  }
}

// Clean up inactive admins
function cleanupInactiveAdmins() {
  const now = new Date();
  for (const [id, admin] of gameState.admins.entries()) {
    const inactiveTime = now.getTime() - admin.joinedAt.getTime();
    if (inactiveTime > 3600000) { // 1 hour
      gameState.admins.delete(id);
      console.log(`Removed inactive admin: ${id}`);
    }
  }
}

// Handle WebSocket connection
async function handleWebSocket(socket: WebSocket, request: Request) {
  const url = new URL(request.url);
  const isAdmin = url.searchParams.get('admin') === 'true';
  
  try {
    for await (const event of socket) {
      if (typeof event === 'string') {
        // Handle message
        try {
          const data = JSON.parse(event);
          await handleMessage(socket, data, isAdmin);
        } catch (error) {
          console.error('Error parsing message:', error);
          socket.send(JSON.stringify({
            type: 'error',
            message: 'Invalid message format'
          }));
        }
      } else if (isWebSocketCloseEvent(event)) {
        // Handle disconnect
        handleDisconnect(socket, isAdmin);
        break;
      } else if (isWebSocketPingEvent(event)) {
        // Handle ping
        continue;
      }
    }
  } catch (error) {
    console.error('WebSocket error:', error);
    handleDisconnect(socket, isAdmin);
  }
}

// Handle incoming messages
async function handleMessage(socket: WebSocket, data: any, isAdmin: boolean) {
  if (isAdmin) {
    await handleAdminMessage(socket, data);
  } else {
    await handlePlayerMessage(socket, data);
  }
}

// Handle admin messages
async function handleAdminMessage(socket: WebSocket, data: any) {
  switch (data.type) {
    case 'admin_auth':
      handleAdminAuth(socket, data.password);
      break;
      
    case 'start_game':
      handleStartGame(socket);
      break;
      
    case 'stop_game':
      handleStopGame(socket);
      break;
      
    case 'call_number':
      handleManualCall(socket);
      break;
      
    case 'reset_game':
      handleResetGame(socket);
      break;
      
    case 'broadcast':
      handleBroadcast(socket, data.message);
      break;
      
    case 'message_player':
      handleMessageToPlayer(socket, data.playerId, data.message);
      break;
      
    case 'remove_player':
      handleRemovePlayer(socket, data.playerId);
      break;
      
    case 'get_state':
      handleGetState(socket);
      break;
  }
}

// Handle player messages
async function handlePlayerMessage(socket: WebSocket, data: any) {
  switch (data.type) {
    case 'register':
      handlePlayerRegistration(socket, data);
      break;
      
    case 'reconnect':
      handlePlayerReconnect(socket, data.playerId);
      break;
      
    case 'mark_number':
      handleMarkNumber(data.playerId, data.number);
      break;
      
    case 'claim_win':
      handleClaimWin(data.playerId);
      break;
      
    case 'ping':
      handlePlayerPing(data.playerId, socket);
      break;
  }
}

// Admin authentication
function handleAdminAuth(socket: WebSocket, password: string) {
  if (password === ADMIN_PASSWORD) {
    const adminId = generateId();
    gameState.admins.set(adminId, {
      id: adminId,
      socket,
      authenticated: true,
      joinedAt: new Date()
    });
    
    socket.send(JSON.stringify({
      type: 'auth_success',
      message: 'Authentication successful'
    }));
    
    // Send current game state
    handleGetState(socket);
    
    console.log(`Admin authenticated: ${adminId}`);
  } else {
    socket.send(JSON.stringify({
      type: 'auth_failed',
      message: 'Invalid password'
    }));
  }
}

// Start game
function handleStartGame(socket: WebSocket) {
  const admin = getAdminBySocket(socket);
  if (!admin || !admin.authenticated) {
    socket.send(JSON.stringify({
      type: 'error',
      message: 'Unauthorized'
    }));
    return;
  }
  
  gameState.gameActive = true;
  gameState.startedAt = new Date();
  
  // Start auto-call
  startAutoCall();
  
  // Broadcast to players
  broadcastToPlayers({
    type: 'game_started',
    message: 'Game started! Numbers will be called automatically.'
  });
  
  // Update admins
  sendGameStateToAdmins();
  
  console.log('Game started by admin');
}

// Stop game
function handleStopGame(socket: WebSocket) {
  const admin = getAdminBySocket(socket);
  if (!admin || !admin.authenticated) {
    socket.send(JSON.stringify({
      type: 'error',
      message: 'Unauthorized'
    }));
    return;
  }
  
  gameState.gameActive = false;
  stopAutoCall();
  
  // Broadcast to players
  broadcastToPlayers({
    type: 'game_stopped',
    message: 'Game has been stopped by admin'
  });
  
  // Update admins
  sendGameStateToAdmins();
  
  console.log('Game stopped by admin');
}

// Manual number call
function handleManualCall(socket: WebSocket) {
  const admin = getAdminBySocket(socket);
  if (!admin || !admin.authenticated) {
    socket.send(JSON.stringify({
      type: 'error',
      message: 'Unauthorized'
    }));
    return;
  }
  
  if (!gameState.gameActive) {
    socket.send(JSON.stringify({
      type: 'error',
      message: 'Game is not active'
    }));
    return;
  }
  
  const result = callNumber();
  
  // Broadcast to players
  broadcastToPlayers({
    type: 'number_called',
    number: result.number,
    display: result.display
  });
  
  // Update admins
  broadcastToAdmins({
    type: 'number_called',
    number: result.number,
    display: result.display
  });
  
  // Check for winners
  checkAllPlayersForWin();
  
  sendGameStateToAdmins();
  
  console.log(`Number called by admin: ${result.display}`);
}

// Reset game
function handleResetGame(socket: WebSocket) {
  const admin = getAdminBySocket(socket);
  if (!admin || !admin.authenticated) {
    socket.send(JSON.stringify({
      type: 'error',
      message: 'Unauthorized'
    }));
    return;
  }
  
  // Reset game state
  gameState.gameActive = false;
  gameState.calledNumbers = [];
  gameState.currentNumber = null;
  gameState.currentNumberDisplay = '';
  gameState.totalPrizes = 0;
  gameState.startedAt = null;
  
  // Reset all players
  for (const player of gameState.players.values()) {
    player.markedNumbers.clear();
    player.won = false;
    player.prize = 0;
  }
  
  // Stop auto-call
  stopAutoCall();
  
  // Broadcast to players
  broadcastToPlayers({
    type: 'game_reset',
    message: 'Game has been reset by admin'
  });
  
  // Update admins
  sendGameStateToAdmins();
  
  console.log('Game reset by admin');
}

// Broadcast message
function handleBroadcast(socket: WebSocket, message: string) {
  const admin = getAdminBySocket(socket);
  if (!admin || !admin.authenticated) {
    socket.send(JSON.stringify({
      type: 'error',
      message: 'Unauthorized'
    }));
    return;
  }
  
  if (!message || message.trim() === '') {
    socket.send(JSON.stringify({
      type: 'error',
      message: 'Message cannot be empty'
    }));
    return;
  }
  
  // Broadcast to all players
  broadcastToPlayers({
    type: 'broadcast',
    message: message.trim()
  });
  
  console.log(`Broadcast sent: ${message}`);
}

// Message to specific player
function handleMessageToPlayer(socket: WebSocket, playerId: string, message: string) {
  const admin = getAdminBySocket(socket);
  if (!admin || !admin.authenticated) {
    socket.send(JSON.stringify({
      type: 'error',
      message: 'Unauthorized'
    }));
    return;
  }
  
  const player = gameState.players.get(playerId);
  if (!player) {
    socket.send(JSON.stringify({
      type: 'error',
      message: 'Player not found'
    }));
    return;
  }
  
  if (!message || message.trim() === '') {
    socket.send(JSON.stringify({
      type: 'error',
      message: 'Message cannot be empty'
    }));
    return;
  }
  
  if (player.socket.readyState === WebSocket.OPEN) {
    player.socket.send(JSON.stringify({
      type: 'message',
      message: message.trim()
    }));
    
    console.log(`Message sent to player ${player.name}: ${message}`);
  }
}

// Remove player
function handleRemovePlayer(socket: WebSocket, playerId: string) {
  const admin = getAdminBySocket(socket);
  if (!admin || !admin.authenticated) {
    socket.send(JSON.stringify({
      type: 'error',
      message: 'Unauthorized'
    }));
    return;
  }
  
  const player = gameState.players.get(playerId);
  if (!player) {
    socket.send(JSON.stringify({
      type: 'error',
      message: 'Player not found'
    }));
    return;
  }
  
  gameState.players.delete(playerId);
  
  // Notify player
  if (player.socket.readyState === WebSocket.OPEN) {
    player.socket.send(JSON.stringify({
      type: 'removed',
      message: 'You have been removed from the game by admin'
    }));
    player.socket.close();
  }
  
  sendGameStateToAdmins();
  
  console.log(`Player removed: ${player.name}`);
}

// Get game state
function handleGetState(socket: WebSocket) {
  const admin = getAdminBySocket(socket);
  if (!admin || !admin.authenticated) {
    socket.send(JSON.stringify({
      type: 'error',
      message: 'Unauthorized'
    }));
    return;
  }
  
  const activePlayers = Array.from(gameState.players.values()).filter(p => p.active);
  
  socket.send(JSON.stringify({
    type: 'game_state',
    state: {
      gameActive: gameState.gameActive,
      calledNumbers: gameState.calledNumbers,
      currentNumber: gameState.currentNumber,
      currentNumberDisplay: gameState.currentNumberDisplay,
      totalPrizes: gameState.totalPrizes,
      playerCount: gameState.players.size,
      activePlayerCount: activePlayers.length
    }
  }));
}

// Player registration
function handlePlayerRegistration(socket: WebSocket, data: any) {
  const playerId = generateId();
  const boardNumbers = generateBoardNumbers(data.gameType, data.boardId);
  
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
  
  gameState.players.set(playerId, player);
  
  // Send welcome message
  socket.send(JSON.stringify({
    type: 'welcome',
    playerId,
    gameState: {
      gameActive: gameState.gameActive,
      calledNumbers: gameState.calledNumbers,
      currentNumber: gameState.currentNumber,
      currentNumberDisplay: gameState.currentNumberDisplay
    }
  }));
  
  // Update admins
  sendGameStateToAdmins();
  
  console.log(`Player registered: ${data.name} (${playerId})`);
}

// Player reconnect
function handlePlayerReconnect(socket: WebSocket, playerId: string) {
  const player = gameState.players.get(playerId);
  if (player) {
    player.socket = socket;
    player.active = true;
    player.lastPing = new Date();
    
    socket.send(JSON.stringify({
      type: 'welcome',
      playerId,
      gameState: {
        gameActive: gameState.gameActive,
        calledNumbers: gameState.calledNumbers,
        currentNumber: gameState.currentNumber,
        currentNumberDisplay: gameState.currentNumberDisplay
      }
    }));
    
    sendGameStateToAdmins();
    
    console.log(`Player reconnected: ${player.name} (${playerId})`);
  } else {
    socket.send(JSON.stringify({
      type: 'error',
      message: 'Player not found'
    }));
  }
}

// Mark number
function handleMarkNumber(playerId: string, number: number) {
  const player = gameState.players.get(playerId);
  if (player && player.active && !player.won) {
    player.markedNumbers.add(number);
    player.lastPing = new Date();
  }
}

// Claim win
function handleClaimWin(playerId: string) {
  const player = gameState.players.get(playerId);
  if (!player || !player.active || player.won || !gameState.gameActive) {
    return;
  }
  
  const winCheck = checkWin(player);
  if (winCheck.won) {
    player.won = true;
    player.prize = calculatePrize(player.stake, gameState.players.size);
    gameState.totalPrizes += player.prize;
    
    // Notify player
    player.socket.send(JSON.stringify({
      type: 'winner',
      winnerName: player.name,
      pattern: winCheck.pattern,
      amount: player.prize
    }));
    
    // Broadcast to others
    broadcastToPlayers({
      type: 'winner_announced',
      winnerName: player.name,
      pattern: winCheck.pattern,
      amount: player.prize
    });
    
    // Update admins
    broadcastToAdmins({
      type: 'winner',
      winnerName: player.name,
      pattern: winCheck.pattern,
      amount: player.prize
    });
    
    sendGameStateToAdmins();
    
    console.log(`Player ${player.name} won with pattern ${winCheck.pattern}: ${player.prize} birr`);
  }
}

// Player ping
function handlePlayerPing(playerId: string, socket: WebSocket) {
  const player = gameState.players.get(playerId);
  if (player) {
    player.lastPing = new Date();
    socket.send(JSON.stringify({ type: 'pong' }));
  }
}

// Get admin by socket
function getAdminBySocket(socket: WebSocket): Admin | undefined {
  for (const admin of gameState.admins.values()) {
    if (admin.socket === socket) {
      return admin;
    }
  }
  return undefined;
}

// Handle disconnect
function handleDisconnect(socket: WebSocket, isAdmin: boolean) {
  if (isAdmin) {
    // Remove admin
    for (const [id, admin] of gameState.admins.entries()) {
      if (admin.socket === socket) {
        gameState.admins.delete(id);
        console.log(`Admin disconnected: ${id}`);
        break;
      }
    }
  } else {
    // Mark player as inactive
    for (const player of gameState.players.values()) {
      if (player.socket === socket) {
        player.active = false;
        console.log(`Player disconnected: ${player.name}`);
        break;
      }
    }
    
    sendGameStateToAdmins();
  }
}

// Serve static files
async function serveStaticFile(req: Request): Promise<Response> {
  const url = new URL(req.url);
  let filePath = url.pathname;
  
  // Default to index.html
  if (filePath === '/' || filePath === '') {
    filePath = '/index.html';
  }
  
  // Remove leading slash
  if (filePath.startsWith('/')) {
    filePath = filePath.substring(1);
  }
  
  // Map to actual files
  const fileMap: Record<string, string> = {
    '': 'index.html',
    'index.html': 'index.html',
    'admin.html': 'admin.html',
    'main.js': 'main.js',
    'admin.js': 'admin.js',
    'config.js': 'config.js',
    'style.css': 'style.css',
    'favicon.ico': ''
  };
  
  const fileName = fileMap[filePath] || filePath;
  
  if (!fileName) {
    return new Response('Not Found', { status: 404 });
  }
  
  try {
    // Try to read the file
    const file = await Deno.readFile(fileName);
    const contentType = getContentType(fileName);
    
    return new Response(file, {
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'no-cache'
      }
    });
  } catch (error) {
    console.error(`Error serving file ${fileName}:`, error);
    
    // Return default response for missing files
    if (fileName === 'index.html') {
      return new Response(`
        <html>
          <head>
            <title>አሰፋ ዲጂታል ቢንጎ ጨዋታ</title>
            <style>
              body { 
                font-family: Arial, sans-serif; 
                text-align: center; 
                padding: 50px; 
                background: #0d47a1; 
                color: white; 
              }
              h1 { color: #ffd700; }
            </style>
          </head>
          <body>
            <h1>አሰፋ ዲጂታል ቢንጎ ጨዋታ</h1>
            <p>Server is running. Please upload frontend files.</p>
            <p>Admin: <a href="/admin.html">/admin.html</a></p>
          </body>
        </html>
      `, {
        headers: { 'Content-Type': 'text/html' }
      });
    }
    
    return new Response('File Not Found', { status: 404 });
  }
}

// Get content type
function getContentType(fileName: string): string {
  const extension = fileName.split('.').pop()?.toLowerCase();
  const types: Record<string, string> = {
    'html': 'text/html',
    'js': 'application/javascript',
    'css': 'text/css',
    'json': 'application/json',
    'png': 'image/png',
    'jpg': 'image/jpeg',
    'jpeg': 'image/jpeg',
    'gif': 'image/gif',
    'ico': 'image/x-icon'
  };
  return types[extension || ''] || 'text/plain';
}

// Main request handler
async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  
  // Handle WebSocket connections
  if (url.pathname === '/ws') {
    const { socket, response } = Deno.upgradeWebSocket(req);
    handleWebSocket(socket, req);
    return response;
  }
  
  // Handle static files
  return serveStaticFile(req);
}

// Start server
const PORT = 8000;
console.log(`Server running on http://localhost:${PORT}`);

// Start cleanup intervals
setInterval(cleanupInactivePlayers, 60000); // Every minute
setInterval(cleanupInactiveAdmins, 300000); // Every 5 minutes

// Start server
serve(handler, { port: PORT });
