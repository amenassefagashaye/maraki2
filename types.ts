export interface Player {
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
  socket?: WebSocket;
  joinedAt: Date;
  lastPing: Date;
}

export interface GameState {
  gameActive: boolean;
  gameType: string;
  calledNumbers: number[];
  currentNumber: number | null;
  currentNumberDisplay: string;
  players: Player[];
  totalPrizes: number;
  autoCallInterval: number | null;
  startedAt: Date | null;
}

export interface Message {
  type: string;
  [key: string]: any;
}

export interface Admin {
  id: string;
  socket: WebSocket;
  authenticated: boolean;
  joinedAt: Date;
}

export interface BoardConfig {
  id: string;
  name: string;
  range: number;
  columns: number;
  rows: number;
  winningPatterns: string[];
}

export const BOARD_CONFIGS: Record<string, BoardConfig> = {
  '75ball': {
    id: '75ball',
    name: '75-Ball Bingo',
    range: 75,
    columns: 5,
    rows: 5,
    winningPatterns: ['row', 'column', 'diagonal', 'four-corners', 'full-house']
  },
  '90ball': {
    id: '90ball',
    name: '90-Ball Bingo',
    range: 90,
    columns: 9,
    rows: 3,
    winningPatterns: ['one-line', 'two-lines', 'full-house']
  },
  '30ball': {
    id: '30ball',
    name: '30-Ball Bingo',
    range: 30,
    columns: 3,
    rows: 3,
    winningPatterns: ['full-house']
  },
  '50ball': {
    id: '50ball',
    name: '50-Ball Bingo',
    range: 50,
    columns: 5,
    rows: 5,
    winningPatterns: ['row', 'column', 'diagonal', 'four-corners', 'full-house']
  },
  'pattern': {
    id: 'pattern',
    name: 'Pattern Bingo',
    range: 75,
    columns: 5,
    rows: 5,
    winningPatterns: ['x-pattern', 'frame', 'postage-stamp', 'small-diamond']
  },
  'coverall': {
    id: 'coverall',
    name: 'Coverall Bingo',
    range: 90,
    columns: 9,
    rows: 5,
    winningPatterns: ['full-board']
  }
};