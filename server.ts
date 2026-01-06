import { serve, acceptWebSocket, join } from "./deps.ts";
import { WebSocketHandler } from "./wsHandler.ts";

const PORT = 8000;
const wsHandler = new WebSocketHandler();

// Serve static files
async function serveStaticFile(req: Request): Promise<Response> {
  const url = new URL(req.url);
  let filePath = url.pathname;
  
  // Default to index.html
  if (filePath === '/') {
    filePath = '/index.html';
  }
  
  // Map paths to frontend files
  const validPaths = [
    '/index.html',
    '/admin.html',
    '/main.js',
    '/admin.js',
    '/config.js',
    '/style.css'
  ];
  
  if (!validPaths.includes(filePath)) {
    return new Response('Not Found', { status: 404 });
  }
  
  try {
    // In production, you would serve from actual file system
    // For now, we'll handle WebSocket and return simple responses for other files
    if (filePath === '/ws') {
      // WebSocket connection
      const { socket, response } = Deno.upgradeWebSocket(req);
      await wsHandler.handleConnection(socket, req);
      return response;
    }
    
    // For demo, return simple HTML
    if (filePath === '/index.html' || filePath === '/admin.html') {
      const html = filePath === '/index.html' 
        ? '<html><body>Redirecting to main page...</body></html>'
        : '<html><body>Admin page - WebSocket only</body></html>';
      
      return new Response(html, {
        headers: { 'Content-Type': 'text/html' }
      });
    }
    
    return new Response('File not served in demo', { status: 404 });
    
  } catch (error) {
    console.error('Error serving file:', error);
    return new Response('Internal Server Error', { status: 500 });
  }
}

// Handle WebSocket upgrade
async function handleWebSocket(req: Request): Promise<Response> {
  const { socket, response } = Deno.upgradeWebSocket(req);
  await wsHandler.handleConnection(socket, req);
  return response;
}

// Main request handler
async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  
  // Handle WebSocket connections
  if (url.pathname === '/ws') {
    return handleWebSocket(req);
  }
  
  // Serve static files
  return serveStaticFile(req);
}

// Start server
console.log(`Server running on http://localhost:${PORT}`);
serve(handler, { port: PORT });

// Cleanup inactive players every 5 minutes
setInterval(() => {
  wsHandler.cleanupInactivePlayers();
}, 300000);

// Also clean up every hour for safety
setInterval(() => {
  // Additional cleanup if needed
}, 3600000);