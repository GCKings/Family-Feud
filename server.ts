import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { createServer as createViteServer } from "vite";
import path from "path";
import { fileURLToPath } from "url";
import os from "os";
import fs from "fs";
import { Low } from "lowdb";
import { JSONFile } from "lowdb/node";

// Types for lowdb
interface Pregunta {
  id: number;
  texto: string;
}

interface Respuesta {
  id: number;
  pregunta_id: number;
  texto: string;
  puntos: number;
}

interface Data {
  preguntas: Pregunta[];
  respuestas: Respuesta[];
  lastPreguntaId: number;
  lastRespuestaId: number;
}

// Compatibility for ESM and CJS
let __filename: string;
let __dirname: string;

try {
  // @ts-ignore
  __filename = fileURLToPath(import.meta.url);
  __dirname = path.dirname(__filename);
} catch (e) {
  // @ts-ignore
  __filename = __filename || (typeof filename !== 'undefined' ? filename : '');
  // @ts-ignore
  __dirname = __dirname || (typeof dirname !== 'undefined' ? dirname : '');
}

// Database path handling
async function getDbPath() {
  return "db.json";
}

async function startServer() {
  const dbPath = await getDbPath();
  const adapter = new JSONFile<Data>(dbPath);
  const db = new Low<Data>(adapter);

  // Read data from JSON file
  await db.read();

  // Initialize data if file was empty
  if (!db.data) {
    db.data = { preguntas: [], respuestas: [], lastPreguntaId: 0, lastRespuestaId: 0 };
  }

  // Seed data if empty
  if (db.data.preguntas.length === 0) {
    db.data.preguntas = [
      { id: 1, texto: "Cosas que haces al despertar" },
      { id: 2, texto: "Frutas que son rojas" }
    ];
    db.data.respuestas = [
      { id: 1, pregunta_id: 1, texto: "Abrir los ojos", puntos: 40 },
      { id: 2, pregunta_id: 1, texto: "Apagar la alarma", puntos: 25 },
      { id: 3, pregunta_id: 1, texto: "Estirarse", puntos: 15 },
      { id: 4, pregunta_id: 1, texto: "Ir al baño", puntos: 10 },
      { id: 5, pregunta_id: 1, texto: "Revisar el celular", puntos: 10 },
      { id: 6, pregunta_id: 2, texto: "Manzana", puntos: 35 },
      { id: 7, pregunta_id: 2, texto: "Fresa", puntos: 30 },
      { id: 8, pregunta_id: 2, texto: "Sandía", puntos: 20 },
      { id: 9, pregunta_id: 2, texto: "Cereza", puntos: 10 },
      { id: 10, pregunta_id: 2, texto: "Frambuesa", puntos: 5 }
    ];
    db.data.lastPreguntaId = 2;
    db.data.lastRespuestaId = 10;
    await db.write();
  }

  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
    },
  });

  const PORT = 3000;

  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));

  // Health check
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", mode: process.env.NODE_ENV });
  });

  // API Routes
  app.get("/api/preguntas", (req, res) => {
    res.json(db.data.preguntas);
  });

  app.get("/api/preguntas/:id/respuestas", (req, res) => {
    const id = parseInt(req.params.id);
    const respuestas = db.data.respuestas.filter(r => r.pregunta_id === id);
    res.json(respuestas);
  });

  app.get("/api/server-info", (req, res) => {
    const interfaces = os.networkInterfaces();
    let localIp = "localhost";
    
    // Prioritize Wi-Fi or Ethernet interfaces
    const priorityNames = ['wi-fi', 'ethernet', 'wlan', 'en0', 'eth0'];
    
    for (const name of Object.keys(interfaces).sort((a, b) => {
      const aLower = a.toLowerCase();
      const bLower = b.toLowerCase();
      const aIdx = priorityNames.findIndex(p => aLower.includes(p));
      const bIdx = priorityNames.findIndex(p => bLower.includes(p));
      if (aIdx !== -1 && bIdx !== -1) return aIdx - bIdx;
      if (aIdx !== -1) return -1;
      if (bIdx !== -1) return 1;
      return 0;
    })) {
      for (const iface of interfaces[name]!) {
        if (iface.family === "IPv4" && !iface.internal) {
          localIp = iface.address;
          break;
        }
      }
      if (localIp !== "localhost") break;
    }
    
    res.json({ 
      localIp, 
      port: PORT,
      fullLocalUrl: `http://${localIp}:${PORT}`
    });
  });

  app.post("/api/importar", async (req, res) => {
    const data = req.body; // Array of { pregunta: string, respuestas: [{ texto: string, puntos: number }] }
    
    for (const item of data) {
      db.data.lastPreguntaId++;
      const pId = db.data.lastPreguntaId;
      db.data.preguntas.push({ id: pId, texto: item.pregunta });
      
      for (const r of item.respuestas) {
        if (r.texto !== undefined && r.texto !== null && r.texto !== "") {
          db.data.lastRespuestaId++;
          db.data.respuestas.push({
            id: db.data.lastRespuestaId,
            pregunta_id: pId,
            texto: r.texto,
            puntos: r.puntos ?? 0
          });
        }
      }
    }

    await db.write();
    res.json({ success: true });
  });

  app.delete("/api/preguntas/:id", async (req, res) => {
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: "ID inválido" });

    db.data.preguntas = db.data.preguntas.filter(p => p.id !== id);
    db.data.respuestas = db.data.respuestas.filter(r => r.pregunta_id !== id);
    
    await db.write();
    res.json({ success: true });
  });

  app.post("/api/preguntas/delete-post", async (req, res) => {
    const { id } = req.body;
    const targetId = parseInt(id);
    if (isNaN(targetId)) return res.status(400).json({ error: "ID inválido" });

    db.data.preguntas = db.data.preguntas.filter(p => p.id !== targetId);
    db.data.respuestas = db.data.respuestas.filter(r => r.pregunta_id !== targetId);
    
    await db.write();
    res.json({ success: true });
  });

  let controllerSocketId: string | null = null;

  // Socket.io Logic
  io.on("connection", (socket) => {
    console.log("A user connected:", socket.id);

    socket.on("request-control", (callback) => {
      // Allow multiple controllers for now to avoid lock-out issues in local environments
      controllerSocketId = socket.id;
      callback({ success: true });
      io.emit("controller-status", { busy: false }); // Keep it false so others can join
    });

    socket.on("check-controller", (callback) => {
      callback({ busy: !!controllerSocketId });
    });

    socket.on("release-control", () => {
      if (controllerSocketId === socket.id) {
        controllerSocketId = null;
        io.emit("controller-status", { busy: false });
      }
    });

    socket.on("reveal-answer", (data) => {
      if (socket.id !== controllerSocketId) return;
      io.emit("answer-revealed", data);
    });

    socket.on("play-error", (data) => {
      if (socket.id !== controllerSocketId) return;
      io.emit("error-played", data);
    });

    socket.on("steal-opportunity", (data) => {
      if (socket.id !== controllerSocketId) return;
      io.emit("steal-opportunity", data);
    });

    socket.on("set-question", (data) => {
      if (socket.id !== controllerSocketId) return;
      io.emit("question-changed", data);
    });

    socket.on("update-teams", (data) => {
      if (socket.id !== controllerSocketId) return;
      io.emit("teams-updated", data);
    });

    socket.on("reveal-all", () => {
      if (socket.id !== controllerSocketId) return;
      io.emit("reveal-all");
    });

    socket.on("timer-control", (data) => {
      if (socket.id !== controllerSocketId) return;
      io.emit("timer-changed", data);
    });

    socket.on("first-turn-used", () => {
      if (socket.id !== controllerSocketId) return;
      io.emit("first-turn-used");
    });

    socket.on("reset-game", (callback) => {
      console.log("Reset game requested by:", socket.id);
      if (socket.id !== controllerSocketId) {
        console.log("Reset denied: not the controller");
        if (typeof callback === "function") callback({ success: false, message: "No tienes permiso para reiniciar el juego." });
        return;
      }
      io.emit("game-reset");
      console.log("Game reset emitted");
      if (typeof callback === "function") callback({ success: true });
    });

    socket.on("disconnect", () => {
      if (controllerSocketId === socket.id) {
        controllerSocketId = null;
        io.emit("controller-status", { busy: false });
      }
      console.log("User disconnected:", socket.id);
    });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    // In production, serve dist folder
    let distPath = path.join(__dirname, "..", "dist");

    // Standard static serving
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      const indexPath = path.join(distPath, "index.html");
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        // Fallback to searching relative to process.cwd()
        const fallbackPath = path.join(process.cwd(), "dist", "index.html");
        if (fs.existsSync(fallbackPath)) {
          res.sendFile(fallbackPath);
        } else {
          res.status(404).send(`Frontend build not found. Tried: ${indexPath} and ${fallbackPath}`);
        }
      }
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
