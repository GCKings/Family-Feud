import React, { useState, useEffect, useCallback } from "react";
import { io, Socket } from "socket.io-client";
import { motion, AnimatePresence } from "motion/react";
import { Trophy, X, Play, RefreshCw, Monitor, Settings, Upload, Search, Clock, Pause, RotateCcw, Trash2, ChevronRight, Share2, Check, LogOut } from "lucide-react";
import Papa from "papaparse";

// Types
interface Pregunta {
  id: number;
  texto: string;
}

interface Respuesta {
  id: number;
  pregunta_id: number;
  texto: string;
  puntos: number;
  revealed?: boolean;
}

const socket: Socket = io(window.location.origin.includes('file://') ? 'http://localhost:3000' : undefined);

const getAnswerFontSizeClass = (text: string) => {
  const len = text.length;
  if (len > 35) return "text-xs md:text-sm";
  if (len > 25) return "text-sm md:text-base";
  if (len > 15) return "text-base md:text-lg";
  return "text-lg md:text-xl";
};

const getPublicAnswerFontSizeClass = (text: string) => {
  const len = text.length;
  if (len > 30) return "text-xs md:text-base leading-tight";
  if (len > 20) return "text-sm md:text-lg leading-tight";
  if (len > 12) return "text-base md:text-xl leading-tight";
  return "text-lg md:text-2xl leading-none";
};

export default function App() {
  const [view, setView] = useState<"selection" | "controller" | "public">("selection");
  const [preguntas, setPreguntas] = useState<Pregunta[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [currentQuestion, setCurrentQuestion] = useState<Pregunta | null>(null);
  const [respuestas, setRespuestas] = useState<Respuesta[]>([]);
  const [errorCount, setErrorCount] = useState(0);
  const [isStealOpportunity, setIsStealOpportunity] = useState(false);
  const [teamRedScore, setTeamRedScore] = useState(0);
  const [teamBlueScore, setTeamBlueScore] = useState(0);
  const [activeTeam, setActiveTeam] = useState<"red" | "blue" | null>(null);
  const [isControllerBusy, setIsControllerBusy] = useState(false);
  const [isQuestionModalOpen, setIsQuestionModalOpen] = useState(false);
  const [isSelectingQuestion, setIsSelectingQuestion] = useState(false);
  const [overlayErrorCount, setOverlayErrorCount] = useState(0);
  const [timer, setTimer] = useState(30);
  const [isTimerRunning, setIsTimerRunning] = useState(false);
  const [isFirstTurn, setIsFirstTurn] = useState(true);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [isSearchVisible, setIsSearchVisible] = useState(false);
  const [notification, setNotification] = useState<{ message: string; type: "success" | "error" } | null>(null);
  const [isCopied, setIsCopied] = useState(false);
  const [isConfirmingReset, setIsConfirmingReset] = useState(false);
  const [isConfirmingDelete, setIsConfirmingDelete] = useState(false);
  const [isPozoClaimed, setIsPozoClaimed] = useState(false);

  const currentPozo = isPozoClaimed ? 0 : respuestas.reduce((sum, r) => sum + (r.revealed ? r.puntos : 0), 0);

  const handleAwardPozo = (team: 'red' | 'blue') => {
    if (isPozoClaimed || currentPozo === 0) return;
    
    const newRed = team === 'red' ? teamRedScore + currentPozo : teamRedScore;
    const newBlue = team === 'blue' ? teamBlueScore + currentPozo : teamBlueScore;
    
    socket.emit("update-teams", { 
      teamRed: newRed, 
      teamBlue: newBlue, 
      activeTeam: null,
      pozoClaimed: true
    });
  };

  const handleCopyLink = async () => {
    let url = "http://localhost:3000"; // Fallback
    
    try {
      const baseUrl = window.location.origin.includes('file://') ? 'http://localhost:3000' : '';
      const response = await fetch(`${baseUrl}/api/server-info`);
      if (response.ok) {
        const data = await response.json();
        if (data.localIp && data.localIp !== "localhost") {
          url = data.fullLocalUrl;
        }
      }
    } catch (e) {
      console.warn("No se pudo obtener la IP local, usando fallback");
    }

    navigator.clipboard.writeText(url).then(() => {
      setIsCopied(true);
      showNotification("¡Enlace de red copiado! Comparte esta URL con otros dispositivos.");
      setTimeout(() => setIsCopied(false), 2000);
    }).catch(() => {
      showNotification("Error al copiar el enlace", "error");
    });
  };

  const showNotification = (message: string, type: "success" | "error" = "success") => {
    setNotification({ message, type });
    setTimeout(() => setNotification(null), 4000);
  };

  // Audio refs
  const correctAudio = React.useRef<HTMLAudioElement | null>(null);
  const strikeAudio = React.useRef<HTMLAudioElement | null>(null);

  const fetchPreguntas = useCallback((retryCount = 0) => {
    const baseUrl = window.location.origin.includes('file://') ? 'http://localhost:3000' : '';
    console.log(`Fetching questions (attempt ${retryCount + 1})...`);
    fetch(`${baseUrl}/api/preguntas`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
        return res.json();
      })
      .then((data) => {
        console.log("Received questions:", data.length);
        setPreguntas(data);
      })
      .catch((error) => {
        console.error("Error fetching questions:", error);
        if (retryCount < 10) {
          console.log("Retrying in 2 seconds...");
          setTimeout(() => fetchPreguntas(retryCount + 1), 2000);
        }
      });
  }, []);

  useEffect(() => {
    fetchPreguntas();

    // Socket listeners for Public view
    socket.on("answer-revealed", (data: { answerId: number }) => {
      setRespuestas((prev) =>
        prev.map((r) => (r.id === data.answerId ? { ...r, revealed: true } : r))
      );
      if (view === "public") {
        correctAudio.current?.play().catch(() => {});
      }
    });

    socket.on("error-played", (data: { count: number; permanent?: boolean }) => {
      if (!data.permanent) {
        // Temporary overlay
        const tempCount = data.count;
        // We use a separate state for the overlay to not interfere with the permanent count
        setOverlayErrorCount(tempCount);
        if (view === "public") {
          strikeAudio.current?.play().catch(() => {});
        }
        setTimeout(() => setOverlayErrorCount(0), 2000);
      }
      // Always update the permanent count for the round
      setErrorCount(data.count);
    });

    socket.on("steal-opportunity", (data: { active: boolean }) => {
      setIsStealOpportunity(data.active);
    });

    socket.on("reveal-all", () => {
      setRespuestas((prev) => prev.map((r) => ({ ...r, revealed: true })));
    });

    socket.on("question-changed", (data: { questionId: number; text: string }) => {
      const baseUrl = window.location.origin.includes('file://') ? 'http://localhost:3000' : '';
      setCurrentQuestion({ id: data.questionId, texto: data.text });
      setErrorCount(0);
      setIsStealOpportunity(false);
      setIsFirstTurn(true);
      setIsPozoClaimed(false);
      fetch(`${baseUrl}/api/preguntas/${data.questionId}/respuestas`)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`);
          return res.json();
        })
        .then((data) => setRespuestas(data.map((r: any) => ({ ...r, revealed: false }))))
        .catch((error) => {
          console.error("Error fetching answers:", error);
          setRespuestas([]);
        });
    });

    socket.on("teams-updated", (data: { teamRed: number; teamBlue: number; activeTeam: "red" | "blue" | null; pozoClaimed?: boolean }) => {
      setTeamRedScore(data.teamRed);
      setTeamBlueScore(data.teamBlue);
      setActiveTeam(data.activeTeam);
      if (data.pozoClaimed !== undefined) {
        setIsPozoClaimed(data.pozoClaimed);
      }
    });

    socket.on("controller-status", (data: { busy: boolean }) => {
      setIsControllerBusy(data.busy);
    });

    socket.on("timer-changed", (data: { seconds?: number; running?: boolean; reset?: boolean }) => {
      if (data.seconds !== undefined) setTimer(data.seconds);
      if (data.running !== undefined) setIsTimerRunning(data.running);
      if (data.reset) {
        setTimer(30);
        setIsTimerRunning(false);
      }
    });

    socket.on("first-turn-used", () => {
      setIsFirstTurn(false);
    });

    // Check initial status
    socket.emit("check-controller", (data: { busy: boolean }) => {
      setIsControllerBusy(data.busy);
    });

    socket.on("game-reset", () => {
      setCurrentQuestion(null);
      setRespuestas([]);
      setErrorCount(0);
      setIsStealOpportunity(false);
      setTeamRedScore(0);
      setTeamBlueScore(0);
      setActiveTeam(null);
      setTimer(30);
      setIsTimerRunning(false);
      setIsFirstTurn(true);
      setIsPozoClaimed(false);
    });

    return () => {
      socket.off("answer-revealed");
      socket.off("error-played");
      socket.off("question-changed");
      socket.off("game-reset");
    };
  }, [view]);

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isTimerRunning && timer > 0) {
      interval = setInterval(() => {
        setTimer((prev) => prev - 1);
      }, 1000);
    } else if (timer === 0 && isTimerRunning) {
      setIsTimerRunning(false);
      socket.emit("timer-control", { running: false, seconds: 0 });
      
      if (view === "controller") {
        const nextCount = errorCount + 1;
        if (nextCount === 3) {
          const nextTeam = activeTeam === 'red' ? 'blue' : (activeTeam === 'blue' ? 'red' : null);
          socket.emit("play-error", { count: 3 });
          socket.emit("steal-opportunity", { active: true });
          socket.emit("update-teams", { 
            teamRed: teamRedScore, 
            teamBlue: teamBlueScore, 
            activeTeam: nextTeam 
          });
        } else if (nextCount < 3) {
          socket.emit("play-error", { count: nextCount });
        }
      }
    }
    return () => clearInterval(interval);
  }, [isTimerRunning, timer, view, errorCount, activeTeam, teamRedScore, teamBlueScore]);

  const handleSelectQuestion = (q: Pregunta) => {
    socket.emit("set-question", { questionId: q.id, text: q.texto });
    setIsQuestionModalOpen(false);
    setSearchTerm("");
  };

  const handleNextQuestion = () => {
    if (!currentQuestion || preguntas.length === 0) return;
    const currentIndex = preguntas.findIndex(q => q.id === currentQuestion.id);
    if (currentIndex === -1) {
      // If current question not found (maybe deleted), pick first
      handleSelectQuestion(preguntas[0]);
      return;
    }
    const nextIndex = (currentIndex + 1) % preguntas.length;
    handleSelectQuestion(preguntas[nextIndex]);
  };

  const handleReveal = (answerId: number) => {
    socket.emit("reveal-answer", { answerId });
  };

  const handleRevealAll = () => {
    socket.emit("reveal-all");
  };

  const handleSetTeam = (team: "red" | "blue" | null) => {
    socket.emit("update-teams", { 
      teamRed: teamRedScore, 
      teamBlue: teamBlueScore, 
      activeTeam: team 
    });
    if (team !== null) {
      socket.emit("timer-control", { seconds: 30, running: false });
      if (isFirstTurn) {
        socket.emit("first-turn-used");
      }
    }
  };

  const handleTimerToggle = () => {
    socket.emit("timer-control", { running: !isTimerRunning });
  };

  const handleTimerReset = () => {
    socket.emit("timer-control", { reset: true });
  };

  const handleStrike = () => {
    const nextCount = errorCount + 1;
    
    if (nextCount === 3) {
      // 3rd strike: Auto-swap team and enable steal
      const nextTeam = activeTeam === 'red' ? 'blue' : (activeTeam === 'blue' ? 'red' : null);
      socket.emit("play-error", { count: 3 });
      socket.emit("steal-opportunity", { active: true });
      socket.emit("update-teams", { 
        teamRed: teamRedScore, 
        teamBlue: teamBlueScore, 
        activeTeam: nextTeam 
      });
    } else if (nextCount > 3) {
      // Reset errors if clicked again after 3
      socket.emit("play-error", { count: 0 });
      socket.emit("steal-opportunity", { active: false });
    } else {
      socket.emit("play-error", { count: nextCount });
    }
  };

  const handleReset = () => {
    if (!isConfirmingReset) {
      setIsConfirmingReset(true);
      showNotification("Haz clic de nuevo para CONFIRMAR el reinicio completo.");
      setTimeout(() => setIsConfirmingReset(false), 5000);
      return;
    }

    setIsConfirmingReset(false);
    socket.emit("reset-game", (response: { success: boolean; message?: string }) => {
      if (response.success) {
        showNotification("¡Éxito! El juego ha sido reiniciado.");
      } else {
        showNotification(response.message || "No se pudo reiniciar el juego.", "error");
      }
    });
  };

  const handleEnterController = () => {
    // Forzamos el acceso al controlador para evitar bloqueos en red local
    socket.emit("request-control", (response: { success: boolean; message?: string }) => {
      if (response.success) {
        setView("controller");
      } else {
        // Si falla el socket, permitimos entrar de todos modos como medida de emergencia
        console.warn("Socket request-control failed, forcing view change");
        setView("controller");
      }
    });
  };

  const handleExitController = () => {
    socket.emit("release-control");
    setView("selection");
  };

  const handleBulkDelete = async () => {
    if (selectedIds.length === 0) return;
    
    if (!isConfirmingDelete) {
      setIsConfirmingDelete(true);
      showNotification(`Haz clic de nuevo para CONFIRMAR la eliminación de ${selectedIds.length} preguntas.`);
      setTimeout(() => setIsConfirmingDelete(false), 5000);
      return;
    }

    setIsConfirmingDelete(false);
    try {
      let successCount = 0;
      // Usamos POST en lugar de DELETE para evitar bloqueos del navegador/proxy
      for (const id of selectedIds) {
        try {
          const baseUrl = window.location.origin.includes('file://') ? 'http://localhost:3000' : '';
          const res = await fetch(`${baseUrl}/api/preguntas/delete-post`, { 
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id })
          });
          if (res.ok) successCount++;
          else console.error(`Failed to delete question ${id}: ${res.status}`);
        } catch (err) {
          console.error(`Fetch error deleting question ${id}:`, err);
        }
      }
      
      if (successCount > 0) {
        fetchPreguntas();
        if (currentQuestion && selectedIds.includes(currentQuestion.id)) {
          setCurrentQuestion(null);
          setRespuestas([]);
        }
        setSelectedIds([]);
        showNotification(`¡Éxito! Se han eliminado ${successCount} preguntas.`);
      } else {
        showNotification("No se pudo eliminar ninguna pregunta. Revisa la consola para más detalles.", "error");
      }
    } catch (error) {
      console.error("Error general al eliminar:", error);
      showNotification("Hubo un problema al procesar la eliminación.", "error");
    }
  };

  const selectAll = () => {
    setSelectedIds(filteredPreguntas.map(q => q.id));
  };

  const deselectAll = () => {
    setSelectedIds([]);
  };

  const toggleSelectQuestion = (id: number) => {
    setSelectedIds(prev => 
      prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]
    );
  };

  const handleImportCSV = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    Papa.parse(file, {
      header: false,
      skipEmptyLines: true,
      complete: async (results) => {
        const formattedData: { pregunta: string, respuestas: { texto: string, puntos: number }[] }[] = [];

        results.data.forEach((row: any) => {
          if (!row || row.length < 2) return;
          
          const qText = row[0]?.trim();
          if (!qText) return;

          // Answers are in columns 1 to 6
          const rawAnswers = row.slice(1, 7)
            .map((a: any) => a?.toString().trim())
            .filter((a: string) => a !== "");

          if (rawAnswers.length === 0) return;

          // Calculate points distribution (summing to 100, favoring first ones)
          const n = rawAnswers.length;
          const sumWeights = (n * (n + 1)) / 2;
          let currentSum = 0;
          const respuestas = rawAnswers.map((texto: string, i: number) => {
            const weight = n - i;
            let puntos = Math.round((100 * weight) / sumWeights);
            
            // Adjust last one to ensure total is exactly 100
            if (i === n - 1) {
              puntos = 100 - currentSum;
            } else {
              currentSum += puntos;
            }
            
            return { texto, puntos: Math.max(1, puntos) };
          });

          formattedData.push({ pregunta: qText, respuestas });
        });

        if (formattedData.length === 0) {
          showNotification("No se encontraron datos válidos. El CSV debe tener al menos 2 columnas: Pregunta y al menos una Respuesta.", "error");
          return;
        }

        try {
          const baseUrl = window.location.origin.includes('file://') ? 'http://localhost:3000' : '';
          const res = await fetch(`${baseUrl}/api/importar`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(formattedData)
          });
          if (res.ok) {
            showNotification(`¡Éxito! Se han importado ${formattedData.length} preguntas con sus respuestas (puntos distribuidos automáticamente).`);
            fetchPreguntas();
          } else {
            const errorData = await res.json().catch(() => ({}));
            showNotification(`Error al importar: ${errorData.error || "Error en el servidor"}`, "error");
          }
        } catch (error) {
          console.error("Import error:", error);
          showNotification("Error de conexión al importar.", "error");
        }
      }
    });
  };

  const filteredPreguntas = preguntas.filter(q => 
    q.texto.toLowerCase().includes(searchTerm.toLowerCase())
  );

  if (view === "selection") {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center p-8 font-sans">
        <motion.h1 
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-6xl font-black mb-12 tracking-tighter uppercase italic text-emerald-500"
        >
          Family Feud
        </motion.h1>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 w-full max-w-2xl">
          <button
            onClick={handleEnterController}
            className="group relative overflow-hidden bg-zinc-900 border border-zinc-800 p-8 rounded-3xl transition-all text-left hover:border-emerald-500/50"
          >
            <Settings className="w-12 h-12 mb-4 transition-transform text-emerald-500 group-hover:scale-110" />
            <h2 className="text-2xl font-bold mb-2">Controlador</h2>
            <p className="text-zinc-500 text-sm">
              Panel para el anfitrión. Controla preguntas, respuestas y errores.
            </p>
          </button>
          <button
            onClick={() => setView("public")}
            className="group relative overflow-hidden bg-zinc-900 border border-zinc-800 p-8 rounded-3xl hover:border-blue-500/50 transition-all text-left"
          >
            <Monitor className="w-12 h-12 mb-4 text-blue-500 group-hover:scale-110 transition-transform" />
            <h2 className="text-2xl font-bold mb-2">Público</h2>
            <p className="text-zinc-500 text-sm">Pantalla para la audiencia. Muestra el tablero y animaciones.</p>
          </button>
        </div>

        <motion.div 
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5 }}
          className="mt-12"
        >
          <button
            onClick={handleCopyLink}
            className="flex items-center gap-3 px-6 py-3 rounded-2xl bg-zinc-900 border border-zinc-800 text-zinc-400 hover:text-emerald-500 hover:border-emerald-500/30 transition-all group"
          >
            {isCopied ? <Check size={18} className="text-emerald-500" /> : <Share2 size={18} className="group-hover:scale-110 transition-transform" />}
            <span className="text-sm font-bold uppercase tracking-widest">Compartir enlace del juego</span>
          </button>
        </motion.div>
      </div>
    );
  }

  if (view === "controller") {
    return (
      <div className="min-h-screen bg-zinc-900 text-zinc-100 p-6 font-sans flex flex-col relative">
        {/* Question Selection Modal */}
        <AnimatePresence>
          {isQuestionModalOpen && (
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-md flex items-center justify-center p-2 md:p-4"
            >
              <motion.div 
                initial={{ scale: 0.9, y: 20 }}
                animate={{ scale: 1, y: 0 }}
                exit={{ scale: 0.9, y: 20 }}
                className="bg-white border border-zinc-200 w-full max-w-6xl max-h-[92vh] rounded-xl md:rounded-2xl shadow-2xl flex flex-col overflow-hidden"
              >
                <div className="p-3 md:p-4 border-b border-zinc-200 flex justify-between items-center bg-white">
                  <div>
                    <h2 className="text-lg md:text-xl font-black uppercase italic tracking-tight text-emerald-600">Gestionar Banco de Preguntas</h2>
                    <p className="text-zinc-500 text-[10px] md:text-xs">Importar o eliminar preguntas (haz clic para seleccionar)</p>
                  </div>
                  <div className="flex flex-col md:flex-row gap-2 md:items-center">
                    <div className="flex items-center gap-3">
                      {isSearchVisible && (
                        <div className="relative w-48 md:w-64">
                          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
                          <input 
                            type="text"
                            autoFocus
                            placeholder="Buscar..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full bg-zinc-50 border border-zinc-200 rounded-lg py-1.5 pl-8 pr-3 text-xs text-zinc-900 focus:outline-none focus:border-emerald-500 transition-all"
                          />
                        </div>
                      )}
                      <button 
                        onClick={() => {
                          setIsSearchVisible(!isSearchVisible);
                          if (isSearchVisible) setSearchTerm("");
                        }}
                        className={`p-2 rounded-xl transition-all border ${
                          isSearchVisible 
                            ? "bg-emerald-50 border-emerald-500 text-emerald-600" 
                            : "bg-zinc-100 border-zinc-200 text-zinc-500 hover:text-zinc-900"
                        }`}
                        title="Buscar"
                      >
                        <Search size={18} />
                      </button>
                      <button 
                        onClick={() => {
                          setIsQuestionModalOpen(false);
                          setSelectedIds([]);
                        }}
                        className="p-2 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-500 transition-colors"
                      >
                        <X size={18} />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="p-3 md:p-4 space-y-3 flex-1 overflow-hidden flex flex-col bg-zinc-50">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2 md:gap-3 overflow-y-auto pr-1 md:pr-2 custom-scrollbar-light flex-1">
                    {filteredPreguntas.length > 0 ? (
                      filteredPreguntas.map((q) => (
                        <div
                          key={q.id}
                          onClick={() => toggleSelectQuestion(q.id)}
                          className={`group cursor-pointer text-left p-2.5 md:p-3 rounded-xl border-2 transition-all flex flex-col gap-1 shadow-sm ${
                                selectedIds.includes(q.id)
                                  ? "bg-red-50 border-red-500 text-red-700"
                                  : "bg-white border-zinc-200 hover:border-red-300 text-zinc-600"
                          }`}
                        >
                          <div className="flex justify-between items-start">
                            <div className="text-[9px] font-bold uppercase tracking-widest text-zinc-400 group-hover:text-zinc-500">#{q.id}</div>
                              <div className={`w-4 h-4 rounded-full border-2 flex items-center justify-center transition-all ${
                                selectedIds.includes(q.id) ? "bg-red-500 border-red-500 text-white" : "border-zinc-300"
                              }`}>
                                {selectedIds.includes(q.id) && <X size={10} strokeWidth={4} />}
                              </div>
                          </div>
                          <div className="text-xs md:text-sm font-semibold leading-snug line-clamp-2 md:line-clamp-none">{q.texto}</div>
                        </div>
                      ))
                    ) : (
                      <div className="col-span-1 md:col-span-3 text-center py-8 md:py-12 text-zinc-400 italic text-sm">
                        No se encontraron resultados
                      </div>
                    )}
                  </div>
                </div>
                
                <div className="p-3 md:p-4 bg-white border-t border-zinc-200 flex justify-between items-center">
                  <div className="flex items-center gap-4">
                    <div className="text-[10px] text-zinc-400 uppercase tracking-[0.2em] font-bold">
                      Total: {preguntas.length} preguntas
                    </div>
                      <div className="flex flex-col gap-1">
                        <label className="flex items-center gap-2 px-4 py-1.5 rounded-lg bg-zinc-100 border border-zinc-200 hover:bg-zinc-200 transition-all text-zinc-600 hover:text-zinc-900 cursor-pointer text-[10px] font-bold uppercase tracking-widest">
                          <Upload size={12} /> Importar Preguntas
                          <input 
                            type="file" 
                            accept=".csv" 
                            className="hidden" 
                            onChange={handleImportCSV}
                          />
                        </label>
                        <span className="text-[8px] text-zinc-400 uppercase tracking-tighter text-center">7 cols: Pregunta + 6 Respuestas</span>
                      </div>
                  </div>
                  {selectedIds.length > 0 && (
                    <button 
                      onClick={handleBulkDelete}
                      className={`flex items-center gap-2 px-6 py-2 rounded-full font-bold uppercase text-xs tracking-widest transition-all shadow-lg ${
                        isConfirmingDelete 
                          ? 'bg-amber-500 text-black hover:bg-amber-400 shadow-amber-500/20 animate-pulse' 
                          : 'bg-red-600 text-white hover:bg-red-500 shadow-red-600/20'
                      }`}
                    >
                      <Trash2 size={14} className={isConfirmingDelete ? 'animate-bounce' : ''} />
                      {isConfirmingDelete ? `¿CONFIRMAR ELIMINAR ${selectedIds.length}?` : `Eliminar Seleccionadas (${selectedIds.length})`}
                    </button>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="max-w-5xl mx-auto w-full flex-1">
          <div className="flex justify-between items-center mb-8">
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Settings className="text-emerald-500" /> Panel de Control
            </h1>
            <div className="flex items-center gap-6">
              {/* Timer Control */}
              <div className="flex items-center gap-4 bg-zinc-800 px-6 py-3 rounded-[24px] border border-zinc-700 shadow-inner">
                <Clock size={24} className={isTimerRunning ? "text-emerald-500 animate-pulse" : "text-zinc-500"} />
                <span className={`font-mono text-3xl font-black w-16 text-center ${timer <= 10 ? 'text-red-500 animate-pulse' : 'text-zinc-100'}`}>
                  {timer}s
                </span>
                <div className="flex gap-2">
                  <button 
                    onClick={handleTimerToggle}
                    className={`p-2.5 rounded-xl transition-colors ${isTimerRunning ? 'bg-amber-500/20 text-amber-500 hover:bg-amber-500/30' : 'bg-emerald-500/20 text-emerald-500 hover:bg-emerald-500/30'}`}
                  >
                    {isTimerRunning ? <Pause size={18} /> : <Play size={18} />}
                  </button>
                  <button 
                    onClick={handleTimerReset}
                    className="p-2.5 rounded-xl bg-zinc-700 text-zinc-400 hover:bg-zinc-600 transition-colors"
                  >
                    <RotateCcw size={18} />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div className="space-y-8">
            {/* Teams Control */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className={`p-4 rounded-3xl border-2 transition-all flex justify-between gap-4 items-stretch ${activeTeam === 'red' ? 'bg-red-500/10 border-red-500 shadow-[0_0_20px_rgba(239,68,68,0.15)]' : 'bg-zinc-800 border-zinc-700'}`}>
                {/* Left Column: Team name and Turn button */}
                <div className="flex-1 flex flex-col justify-between gap-3">
                  <h3 className="text-lg font-bold text-red-500 uppercase tracking-widest">Equipo Rojo</h3>
                  <button 
                    onClick={() => handleSetTeam(activeTeam === 'red' ? null : 'red')}
                    className={`w-full py-2.5 px-4 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${activeTeam === 'red' ? 'bg-red-600 text-white shadow-lg shadow-red-900/30' : 'bg-zinc-700 text-zinc-400 hover:bg-zinc-600'}`}
                  >
                    {activeTeam === 'red' ? 'Quitar Turno' : 'Dar Turno'}
                  </button>
                </div>
                {/* Right Column: Score (Double height) */}
                <div className="flex items-center justify-center px-4 border-l border-zinc-700/50 min-w-[90px]">
                  <div className="text-5xl font-black italic text-zinc-100">{teamRedScore}</div>
                </div>
              </div>

              <div className={`p-4 rounded-3xl border-2 transition-all flex justify-between gap-4 items-stretch ${activeTeam === 'blue' ? 'bg-blue-500/10 border-blue-500 shadow-[0_0_20px_rgba(59,130,246,0.15)]' : 'bg-zinc-800 border-zinc-700'}`}>
                {/* Left Column: Team name and Turn button */}
                <div className="flex-1 flex flex-col justify-between gap-3">
                  <h3 className="text-lg font-bold text-blue-500 uppercase tracking-widest">Equipo Azul</h3>
                  <button 
                    onClick={() => handleSetTeam(activeTeam === 'blue' ? null : 'blue')}
                    className={`w-full py-2.5 px-4 rounded-xl text-xs font-black uppercase tracking-wider transition-all ${activeTeam === 'blue' ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/30' : 'bg-zinc-700 text-zinc-400 hover:bg-zinc-600'}`}
                  >
                    {activeTeam === 'blue' ? 'Quitar Turno' : 'Dar Turno'}
                  </button>
                </div>
                {/* Right Column: Score (Double height) */}
                <div className="flex items-center justify-center px-4 border-l border-zinc-700/50 min-w-[90px]">
                  <div className="text-5xl font-black italic text-zinc-100">{teamBlueScore}</div>
                </div>
              </div>
            </div>

            {/* Current Game Control */}
            <div className="space-y-6">
              {(!currentQuestion || isSelectingQuestion) ? (
                <div className="bg-zinc-800 border border-zinc-700 p-8 rounded-[40px] flex flex-col gap-6 shadow-xl h-[800px]">
                   <div className="flex justify-between items-center bg-zinc-800">
                     <h2 className="text-xl font-bold flex items-center gap-2 text-emerald-500"><Search size={24} /> Elegir Pregunta a Proyectar</h2>
                     {currentQuestion && (
                        <button 
                          onClick={() => setIsSelectingQuestion(false)}
                          className="px-4 py-2 rounded-full border border-zinc-600 text-zinc-400 hover:text-white hover:bg-zinc-700 transition-all text-xs font-bold uppercase tracking-widest"
                        >
                          Volver a Pregunta Activa
                        </button>
                     )}
                   </div>
                   <div className="relative">
                      <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-zinc-500" />
                      <input 
                        type="text"
                        placeholder="Buscar en el banco de preguntas..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full bg-zinc-900 border border-zinc-700 rounded-2xl py-4 pl-12 pr-4 text-zinc-100 focus:outline-none focus:border-emerald-500 transition-all"
                      />
                   </div>
                   <div className="flex flex-col gap-3 overflow-y-auto custom-scrollbar-light flex-1 pr-2">
                     {filteredPreguntas.length > 0 ? filteredPreguntas.map(q => (
                         <button 
                            key={q.id}
                            onClick={() => {
                               handleSelectQuestion(q);
                               setIsSelectingQuestion(false);
                            }}
                            className="bg-zinc-900 border border-zinc-700 hover:border-emerald-500 p-6 rounded-2xl text-left flex gap-4 transition-all group"
                         >
                           <span className="text-zinc-600 font-black text-xl group-hover:text-emerald-500 transition-colors">#{q.id}</span>
                           <span className="text-xl font-bold text-zinc-300 group-hover:text-white transition-colors">{q.texto}</span>
                         </button>
                     )) : (
                         <div className="text-center text-zinc-500 py-12 italic">No hay preguntas disponibles...</div>
                     )}
                   </div>
                </div>
              ) : (
                <>
                  <div className="bg-zinc-800 border border-zinc-700 p-8 rounded-[40px] relative overflow-hidden shadow-xl">
                    <h2 className="text-xs font-bold text-zinc-500 uppercase tracking-widest mb-3">Pregunta Activa</h2>
                    <p className="text-4xl font-bold leading-tight pr-32">{currentQuestion.texto}</p>
                    <div className="flex gap-4 mt-4">
                      <button 
                        onClick={() => setIsSelectingQuestion(true)}
                        className="text-xs font-bold text-emerald-500 hover:text-emerald-400 transition-colors uppercase tracking-widest flex items-center gap-1"
                      >
                        <RefreshCw size={12} /> Cambiar pregunta
                      </button>
                      <button 
                        onClick={handleNextQuestion}
                        className="text-xs font-bold text-zinc-400 hover:text-white transition-colors uppercase tracking-widest flex items-center gap-1"
                      >
                        <ChevronRight size={14} /> Siguiente pregunta
                      </button>
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className="flex justify-between items-end px-2">
                      <h2 className="text-xs font-bold text-zinc-500 uppercase tracking-widest">Tablero de Respuestas</h2>
                      <button 
                        onClick={handleRevealAll}
                        className="text-[10px] font-bold uppercase tracking-widest text-zinc-500 hover:text-white transition-colors flex items-center gap-1 bg-zinc-800 px-3 py-1 rounded-full border border-zinc-700"
                      >
                        <Monitor size={12} /> Revelar todo (sin puntos)
                      </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {respuestas.map((r, idx) => (
                        <button
                          key={r.id}
                          disabled={r.revealed}
                          onClick={() => handleReveal(r.id)}
                          className={`flex items-center justify-between p-5 rounded-3xl border-2 transition-all ${
                            r.revealed
                              ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-400/50 cursor-not-allowed"
                              : "bg-zinc-800 border-zinc-700 hover:border-emerald-500/50 group"
                          }`}
                        >
                          <div className="flex items-center gap-4 min-w-0 flex-1 mr-2 text-left">
                            <span className="w-10 h-10 flex-shrink-0 flex items-center justify-center rounded-full bg-zinc-700 text-zinc-400 text-sm font-bold">
                              {idx + 1}
                            </span>
                            <span className={`font-bold leading-tight break-words ${getAnswerFontSizeClass(r.texto)}`}>
                              {r.texto}
                            </span>
                          </div>
                          <div className="flex items-center gap-4 flex-shrink-0">
                            <span className="text-2xl font-black italic">{r.puntos}</span>
                            {!r.revealed && <Play size={20} className="text-emerald-500 opacity-0 group-hover:opacity-100 transition-opacity" />}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <button
                      onClick={handleStrike}
                      className="flex flex-col items-center justify-center gap-1 p-6 md:p-8 rounded-[30px] bg-red-500/10 border-2 border-red-500/50 text-red-500 hover:bg-red-500 hover:text-white transition-all font-bold"
                    >
                      <div className="flex gap-3 mb-2">
                        {Array.from({ length: 3 }).map((_, i) => (
                          <X key={i} size={36} className={i < errorCount ? "opacity-100" : "opacity-20"} strokeWidth={6} />
                        ))}
                      </div>
                      <span className="text-lg uppercase tracking-[0.2em]">Marcar Error</span>
                    </button>

                    <div className="bg-zinc-900 border border-zinc-700 p-6 rounded-[30px] flex flex-col items-center justify-center gap-3">
                      <div className="flex items-center gap-2">
                        <span className="text-zinc-500 text-xs font-bold uppercase tracking-widest">Pozo de la Ronda</span>
                        {isStealOpportunity && (
                          <span className="text-[10px] bg-amber-500/20 border border-amber-500 text-amber-500 px-2 py-0.5 rounded-full font-bold uppercase tracking-wider animate-pulse">
                            Robo
                          </span>
                        )}
                      </div>
                      <div className="text-3xl font-black italic text-[#D4AF37] drop-shadow-[0_0_15px_rgba(212,175,55,0.3)]">
                        {isPozoClaimed ? "¡ENTREGADO!" : `${currentPozo} pts`}
                      </div>
                      <div className="flex gap-2 w-full mt-1">
                        <button
                          onClick={() => handleAwardPozo('red')}
                          disabled={currentPozo === 0}
                          className="flex-1 py-1 px-4 h-12 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-30 disabled:pointer-events-none text-white font-bold uppercase text-xs tracking-wider transition-all"
                        >
                          Sumar a Rojo
                        </button>
                        <button
                          onClick={() => handleAwardPozo('blue')}
                          disabled={currentPozo === 0}
                          className="flex-1 py-1 px-4 h-12 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-30 disabled:pointer-events-none text-white font-bold uppercase text-xs tracking-wider transition-all"
                        >
                          Sumar a Azul
                        </button>
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Footer Controls */}
        <div className="max-w-6xl mx-auto w-full mt-12 pt-8 border-t border-zinc-800 flex justify-center items-center gap-6 flex-wrap">
          <button 
            onClick={() => setIsQuestionModalOpen(true)}
            className="flex items-center gap-2 px-6 py-3 rounded-xl bg-zinc-800 text-zinc-300 font-bold uppercase text-sm tracking-widest hover:bg-zinc-700 transition-all border border-zinc-700"
          >
            <Settings size={16} /> Gestionar Preguntas
          </button>
          <button 
            onClick={handleExitController} 
            className="flex items-center gap-2 px-6 py-3 rounded-xl bg-zinc-800 text-zinc-500 hover:bg-zinc-700 hover:text-white border border-zinc-700 transition-all text-sm font-bold uppercase tracking-widest"
          >
            <LogOut size={16} /> Cerrar Sesión
          </button>
          <button
            onClick={handleReset}
            className={`flex items-center gap-2 px-6 py-3 rounded-xl transition-all text-sm font-bold uppercase tracking-widest border ${
              isConfirmingReset 
                ? 'bg-red-600 text-white border-red-500 animate-pulse shadow-lg shadow-red-950/50' 
                : 'bg-zinc-800 text-zinc-400 hover:bg-red-900/20 hover:text-red-500 border-zinc-700'
            }`}
          >
            <RefreshCw size={16} className={isConfirmingReset ? 'animate-spin' : ''} />
            {isConfirmingReset ? '¿SEGURO? CLICK DE NUEVO' : 'Reiniciar Todo el Juego'}
          </button>
        </div>
      </div>
    );
  }

  // Public View
  return (
    <div className="h-screen bg-[#050520] text-white flex flex-col items-center justify-between p-6 overflow-hidden font-sans relative">
      {/* Background Glow */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,rgba(212,175,55,0.05),transparent_70%)]" />
      
      {/* Hidden Audio Elements */}
      <audio ref={correctAudio} src="https://assets.mixkit.co/active_storage/sfx/2019/2019-preview.mp3" />
      <audio ref={strikeAudio} src="https://assets.mixkit.co/active_storage/sfx/2020/2020-preview.mp3" />

      {/* Header / Logo Area */}
      <div className="w-full flex justify-between items-start z-10">
        <div className="flex flex-col">
          <div className="text-2xl font-black italic tracking-tighter text-[#D4AF37] uppercase">
            Family Feud
          </div>
          <div className="flex gap-2 items-center mt-2">
            {isStealOpportunity && (
              <motion.div 
                initial={{ x: -20, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                className="bg-emerald-500 text-white text-[10px] font-bold px-3 py-1 rounded-full uppercase tracking-widest shadow-[0_0_15px_rgba(16,185,129,0.5)]"
              >
                ¡Oportunidad de Robo!
              </motion.div>
            )}
            {/* Public Timer */}
            <motion.div 
              animate={{ 
                scale: timer <= 10 && timer > 0 ? [1, 1.1, 1] : 1,
                borderColor: timer <= 10 && timer > 0 ? '#ef4444' : '#D4AF37'
              }}
              transition={{ repeat: timer <= 10 && timer > 0 ? Infinity : 0, duration: 0.5 }}
              className={`flex items-center gap-2 px-4 py-1 rounded-full border-2 bg-[#0a0a3a]/80 backdrop-blur-md shadow-lg ${timer <= 10 && timer > 0 ? 'text-red-500' : 'text-[#D4AF37]'}`}
            >
              <Clock size={14} className={isTimerRunning ? "animate-pulse" : ""} />
              <span className="font-black italic text-lg w-8 text-center">{timer}</span>
            </motion.div>
          </div>
        </div>
        <div className="flex gap-4 items-center">
           {/* Team Red Score */}
           <div className="relative">
             <motion.div 
              animate={{ scale: activeTeam === 'red' ? 1.05 : 1, opacity: activeTeam === 'red' ? 1 : 0.7 }}
              className={`bg-[#0a0a3a] border-2 ${activeTeam === 'red' ? 'border-red-500 shadow-[0_0_20px_rgba(239,68,68,0.3)]' : 'border-zinc-800'} px-6 py-2 rounded-2xl text-center min-w-[120px]`}
            >
              <div className="text-[10px] font-bold uppercase tracking-widest text-red-500 mb-0.5">Rojo</div>
              <div className="text-3xl font-black italic">{teamRedScore}</div>
            </motion.div>
            {activeTeam === 'red' && errorCount > 0 && (
              <div className="absolute -bottom-6 left-0 right-0 flex justify-center gap-1">
                {Array.from({ length: Math.min(errorCount, 3) }).map((_, i) => (
                  <X key={i} size={16} className="text-red-500 drop-shadow-[0_0_5px_rgba(239,68,68,0.5)]" strokeWidth={4} />
                ))}
              </div>
            )}
           </div>

            {/* Central Pozo */}
            <div className="bg-[#050520] border-2 border-[#D4AF37] px-5 py-2.5 rounded-2xl text-center min-w-[130px] shadow-[0_0_25px_rgba(212,175,55,0.25)] flex flex-col justify-center items-center">
              <div className="text-[9px] font-black uppercase tracking-widest text-[#D4AF37]/80">Pozo de Ronda</div>
              <div className={`font-black italic drop-shadow-[0_0_10px_rgba(212,175,55,0.4)] ${isPozoClaimed ? "text-sm text-emerald-400 mt-2 font-bold" : "text-4xl text-[#D4AF37]"}`}>
                {isPozoClaimed ? "¡ENTREGADO!" : currentPozo}
              </div>
            </div>

          {/* Team Blue Score */}
          <div className="relative">
            <motion.div 
              animate={{ scale: activeTeam === 'blue' ? 1.05 : 1, opacity: activeTeam === 'blue' ? 1 : 0.7 }}
              className={`bg-[#0a0a3a] border-2 ${activeTeam === 'blue' ? 'border-blue-500 shadow-[0_0_20px_rgba(59,130,246,0.3)]' : 'border-zinc-800'} px-6 py-2 rounded-2xl text-center min-w-[120px]`}
            >
              <div className="text-[10px] font-bold uppercase tracking-widest text-blue-500 mb-0.5">Azul</div>
              <div className="text-3xl font-black italic">{teamBlueScore}</div>
            </motion.div>
            {activeTeam === 'blue' && errorCount > 0 && (
              <div className="absolute -bottom-6 left-0 right-0 flex justify-center gap-1">
                {Array.from({ length: Math.min(errorCount, 3) }).map((_, i) => (
                  <X key={i} size={16} className="text-blue-500 drop-shadow-[0_0_5px_rgba(59,130,246,0.5)]" strokeWidth={4} />
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="w-full max-w-6xl z-10 flex-1 flex flex-col justify-center gap-6">
        {currentQuestion ? (
          <>
            {/* Question Display */}
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              className="text-center"
            >
              <h1 className="text-4xl md:text-5xl font-black uppercase italic tracking-tighter text-transparent bg-clip-text bg-gradient-to-b from-white to-[#D4AF37] leading-tight">
                {currentQuestion.texto}
              </h1>
            </motion.div>

            {/* Board - 2 columns, 6 slots */}
            <div className="grid grid-cols-2 gap-4 bg-[#0a0a3a]/50 p-6 rounded-[40px] border-4 border-[#D4AF37]/30 backdrop-blur-xl shadow-[0_0_50px_rgba(0,0,0,0.5)]">
              {Array.from({ length: 6 }).map((_, idx) => {
                const r = respuestas[idx];
                return (
                  <div key={r?.id || `empty-${idx}`} className="h-16 md:h-20 perspective-1000">
                    {r ? (
                      <motion.div
                        className="relative w-full h-full transition-all duration-500 preserve-3d"
                        animate={{ rotateX: r.revealed ? 180 : 0 }}
                        style={{ transformStyle: "preserve-3d" }}
                      >
                        {/* Front (Hidden) */}
                        <div className="absolute inset-0 backface-hidden bg-gradient-to-br from-[#000066] to-[#000033] rounded-2xl border-2 border-[#D4AF37]/40 flex items-center justify-center shadow-lg">
                          <div className="w-10 h-10 md:w-12 md:h-12 rounded-full bg-[#D4AF37]/20 border border-[#D4AF37]/50 flex items-center justify-center text-2xl md:text-3xl font-black italic text-[#D4AF37]">
                            {idx + 1}
                          </div>
                        </div>
                        {/* Back (Revealed) */}
                        <div 
                          className="absolute inset-0 backface-hidden bg-gradient-to-br from-[#D4AF37] to-[#B8860B] rounded-2xl border-2 border-white/30 flex items-center justify-between px-6 shadow-lg"
                          style={{ transform: "rotateX(180deg)" }}
                        >
                          <div className="flex-1 min-w-0 pr-2 text-left">
                            <span className={`font-bold uppercase tracking-tight text-[#050520] break-words line-clamp-2 ${getPublicAnswerFontSizeClass(r.texto)}`}>
                              {r.texto}
                            </span>
                          </div>
                          <span className="text-2xl md:text-3xl font-black italic bg-[#050520]/20 text-[#050520] px-3 py-1 rounded-lg flex-shrink-0">{r.puntos}</span>
                        </div>
                      </motion.div>
                    ) : (
                      <div className="w-full h-full bg-black/20 rounded-2xl border border-white/5" />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Main Stage spacing */}
          </>
        ) : (
          <div className="text-center space-y-8">
            <motion.div
              animate={{ scale: [1, 1.05, 1] }}
              transition={{ duration: 4, repeat: Infinity }}
              className="text-7xl md:text-9xl font-black uppercase italic tracking-tighter text-transparent bg-clip-text bg-gradient-to-b from-[#D4AF37] to-[#B8860B]"
            >
              Family Feud
            </motion.div>
            <p className="text-[#D4AF37]/50 text-xl md:text-2xl font-medium tracking-widest uppercase">Esperando al anfitrión...</p>
          </div>
        )}
      </div>

      {/* Error Overlay */}
      <AnimatePresence>
        {overlayErrorCount > 0 && (
          <motion.div
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.5 }}
            className="fixed inset-0 z-50 flex items-center justify-center pointer-events-none bg-red-900/20 backdrop-blur-sm"
          >
            <div className="flex gap-8">
              {Array.from({ length: overlayErrorCount }).map((_, i) => (
                <motion.div
                  key={i}
                  initial={{ rotate: -45, opacity: 0 }}
                  animate={{ rotate: 0, opacity: 1 }}
                  transition={{ delay: i * 0.1 }}
                >
                  <X className="w-48 h-48 md:w-64 md:h-64 text-red-600 drop-shadow-[0_0_50px_rgba(220,38,38,0.8)]" strokeWidth={6} />
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <button 
        onClick={() => setView("selection")}
        className="absolute bottom-4 right-4 text-zinc-800 hover:text-zinc-600 transition-colors text-[10px] uppercase tracking-widest"
      >
        Configuración
      </button>

      {/* Notification Toast */}
      <AnimatePresence>
        {notification && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.9 }}
            className="fixed bottom-8 left-1/2 -translate-x-1/2 z-[100] pointer-events-none"
          >
            <div className={`px-6 py-3 rounded-2xl shadow-2xl border flex items-center gap-3 backdrop-blur-xl ${
              notification.type === 'success' 
                ? 'bg-emerald-500/90 border-emerald-400 text-white' 
                : 'bg-red-500/90 border-red-400 text-white'
            }`}>
              {notification.type === 'success' ? <Trophy size={18} /> : <X size={18} />}
              <span className="font-bold text-sm tracking-tight">{notification.message}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
