import { BOARD_CONFIGS } from "./types.ts";
import { v4 as uuidv4 } from "./deps.ts";

export class GameLogic {
  private gameState: any;
  
  constructor() {
    this.gameState = {
      gameActive: false,
      gameType: '75ball',
      calledNumbers: [],
      currentNumber: null,
      currentNumberDisplay: '',
      players: [],
      totalPrizes: 0,
      autoCallInterval: null,
      startedAt: null
    };
  }
  
  // Generate board numbers
  generateBoardNumbers(gameType: string, boardId: number): number[] {
    const config = BOARD_CONFIGS[gameType];
    if (!config) return [];
    
    const numbers: number[] = [];
    const allNumbers = Array.from({length: config.range}, (_, i) => i + 1);
    
    switch(gameType) {
      case '75ball':
      case '50ball':
      case 'pattern':
        // 5x5 board with columns
        for (let col = 0; col < config.columns; col++) {
          const colRange = gameType === '75ball' 
            ? [col * 15 + 1, (col + 1) * 15]
            : [col * 10 + 1, (col + 1) * 10];
          const colNumbers: number[] = [];
          while (colNumbers.length < 5) {
            const num = Math.floor(Math.random() * (colRange[1] - colRange[0] + 1)) + colRange[0];
            if (!colNumbers.includes(num)) {
              colNumbers.push(num);
            }
          }
          numbers.push(...colNumbers.sort((a, b) => a - b));
        }
        break;
        
      case '90ball':
        // 9x3 board with 1-90
        const ninetyBoard: number[][] = Array(3).fill(0).map(() => Array(9).fill(0));
        const colRanges90 = [
          [1, 9], [10, 19], [20, 29], [30, 39], [40, 49],
          [50, 59], [60, 69], [70, 79], [80, 90]
        ];
        
        for (let col = 0; col < 9; col++) {
          const [min, max] = colRanges90[col];
          const colNumbers: number[] = [];
          while (colNumbers.length < 3) {
            const num = Math.floor(Math.random() * (max - min + 1)) + min;
            if (!colNumbers.includes(num)) {
              colNumbers.push(num);
            }
          }
          colNumbers.sort((a, b) => a - b);
          for (let row = 0; row < 3; row++) {
            ninetyBoard[row][col] = colNumbers[row];
          }
        }
        
        // Flatten board
        for (let row = 0; row < 3; row++) {
          for (let col = 0; col < 9; col++) {
            if (ninetyBoard[row][col] > 0) {
              numbers.push(ninetyBoard[row][col]);
            }
          }
        }
        break;
        
      case '30ball':
        // 3x3 board
        const shuffled = allNumbers.sort(() => Math.random() - 0.5);
        numbers.push(...shuffled.slice(0, 9));
        break;
        
      case 'coverall':
        // 9x5 board (45 numbers)
        const shuffled90 = allNumbers.sort(() => Math.random() - 0.5);
        numbers.push(...shuffled90.slice(0, 45));
        break;
    }
    
    return numbers;
  }
  
  // Call a new number
  callNumber(gameType: string): { number: number; display: string } {
    const config = BOARD_CONFIGS[gameType];
    if (!config) {
      return { number: 0, display: '' };
    }
    
    let number: number;
    do {
      number = Math.floor(Math.random() * config.range) + 1;
    } while (this.gameState.calledNumbers.includes(number));
    
    this.gameState.calledNumbers.push(number);
    this.gameState.currentNumber = number;
    
    let display = number.toString();
    if (['75ball', '50ball', 'pattern'].includes(gameType)) {
      const letters = 'BINGO';
      const columnSize = gameType === '75ball' ? 15 : 10;
      const columnIndex = Math.floor((number - 1) / columnSize);
      const letter = letters[Math.min(columnIndex, 4)];
      display = `${letter}-${number}`;
    }
    
    this.gameState.currentNumberDisplay = display;
    return { number, display };
  }
  
  // Check if player has won
  checkWin(player: any, gameType: string): { won: boolean; pattern: string } {
    const config = BOARD_CONFIGS[gameType];
    if (!config) return { won: false, pattern: '' };
    
    const marked = new Set(player.markedNumbers);
    const boardNumbers = player.boardNumbers;
    
    // Add free space for 75-ball, 50-ball, and pattern games
    if (['75ball', '50ball', 'pattern'].includes(gameType)) {
      marked.add(0); // Free space at center
    }
    
    switch(gameType) {
      case '75ball':
      case '50ball':
        return this.check75BallWin(marked, boardNumbers, gameType);
      case '90ball':
        return this.check90BallWin(marked, boardNumbers);
      case '30ball':
        return this.check30BallWin(marked, boardNumbers);
      case 'pattern':
        return this.checkPatternWin(marked, boardNumbers, player);
      case 'coverall':
        return this.checkCoverallWin(marked, boardNumbers);
      default:
        return { won: false, pattern: '' };
    }
  }
  
  private check75BallWin(marked: Set<number>, boardNumbers: number[], gameType: string) {
    const size = 5;
    
    // Check rows
    for (let row = 0; row < size; row++) {
      let complete = true;
      for (let col = 0; col < size; col++) {
        const index = row * size + col;
        if (row === 2 && col === 2 && gameType === '75ball') continue; // Free space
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
        if (row === 2 && col === 2 && gameType === '75ball') continue; // Free space
        if (!marked.has(boardNumbers[index])) {
          complete = false;
          break;
        }
      }
      if (complete) return { won: true, pattern: 'column' };
    }
    
    // Check diagonal
    let diag1Complete = true;
    for (let i = 0; i < size; i++) {
      const index = i * size + i;
      if (i === 2 && gameType === '75ball') continue; // Free space
      if (!marked.has(boardNumbers[index])) {
        diag1Complete = false;
        break;
      }
    }
    if (diag1Complete) return { won: true, pattern: 'diagonal' };
    
    let diag2Complete = true;
    for (let i = 0; i < size; i++) {
      const index = i * size + (size - 1 - i);
      if (i === 2 && gameType === '75ball') continue; // Free space
      if (!marked.has(boardNumbers[index])) {
        diag2Complete = false;
        break;
      }
    }
    if (diag2Complete) return { won: true, pattern: 'diagonal' };
    
    // Check four corners
    const corners = [
      0, // top-left
      size - 1, // top-right
      size * (size - 1), // bottom-left
      size * size - 1 // bottom-right
    ];
    if (corners.every(corner => marked.has(boardNumbers[corner]))) {
      return { won: true, pattern: 'four-corners' };
    }
    
    // Check full house
    const allMarked = boardNumbers.every((num, index) => {
      if (index === 12 && gameType === '75ball') return true; // Free space
      return marked.has(num);
    });
    if (allMarked) return { won: true, pattern: 'full-house' };
    
    return { won: false, pattern: '' };
  }
  
  private check90BallWin(marked: Set<number>, boardNumbers: number[]) {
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
    
    // Check full house (all numbers marked)
    const allMarked = boardNumbers.every(num => num === 0 || marked.has(num));
    if (allMarked) return { won: true, pattern: 'full-house' };
    
    return { won: false, pattern: '' };
  }
  
  private check30BallWin(marked: Set<number>, boardNumbers: number[]) {
    // Full house only for 30-ball
    const allMarked = boardNumbers.every(num => marked.has(num));
    if (allMarked) return { won: true, pattern: 'full-house' };
    
    return { won: false, pattern: '' };
  }
  
  private checkPatternWin(marked: Set<number>, boardNumbers: number[], player: any) {
    // For pattern bingo, we check predefined patterns
    const patterns = {
      'x-pattern': [0, 4, 6, 8, 12, 16, 18, 20, 24], // X pattern indices
      'frame': [0, 1, 2, 3, 4, 5, 9, 10, 14, 15, 19, 20, 21, 22, 23, 24], // Frame indices
      'postage-stamp': [0, 1, 5, 6, 18, 19, 23, 24], // Four corners in quadrants
      'small-diamond': [7, 11, 12, 13, 17] // Diamond pattern
    };
    
    for (const [pattern, indices] of Object.entries(patterns)) {
      if (indices.every(index => 
        index === 12 || marked.has(boardNumbers[index]) // Center is free
      )) {
        return { won: true, pattern };
      }
    }
    
    return { won: false, pattern: '' };
  }
  
  private checkCoverallWin(marked: Set<number>, boardNumbers: number[]) {
    // Full board (all 45 numbers)
    const allMarked = boardNumbers.every(num => marked.has(num));
    if (allMarked) return { won: true, pattern: 'full-board' };
    
    return { won: false, pattern: '' };
  }
  
  // Calculate prize amount
  calculatePrize(stake: number, playerCount: number): number {
    const serviceCharge = 0.03; // 3%
    const prizePool = stake * playerCount * 0.8; // 80% of total stakes
    const prize = prizePool * (1 - serviceCharge);
    return Math.floor(prize);
  }
  
  getState() {
    return this.gameState;
  }
  
  setState(state: any) {
    this.gameState = { ...this.gameState, ...state };
  }
}