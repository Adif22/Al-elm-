import React, { useState, useRef, useEffect } from 'react';
import { ChatMessage, getSystemPrompt } from '../types';
import { generateScholarResponse, transcribeAudio, connectLiveSession, decode, decodeAudioData, createPcmBlob } from '../services/geminiService';
import { useApp } from '../contexts/AppContext';
import { LiveServerMessage } from '@google/genai';

const ScholarChat: React.FC = () => {
  const { settings } = useApp();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  
  // Settings - Default to 'fast'
  const [mode, setMode] = useState<'deep' | 'fast'>('fast');
  const [useSearch, setUseSearch] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  
  // Attachments & Voice (Single Turn)
  const [attachment, setAttachment] = useState<{data: string, mimeType: string, preview: string} | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);

  // Live Mode (Continuous)
  const [isLiveMode, setIsLiveMode] = useState(false);
  const [liveStatus, setLiveStatus] = useState<'connecting' | 'connected' | 'error' | 'disconnected'>('disconnected');
  const sessionPromiseRef = useRef<Promise<any> | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const inputContextRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  // Initialize greeting on language change
  useEffect(() => {
     setMessages([{
        id: 'welcome',
        role: 'model',
        text: settings.language === 'Bangla' 
            ? "আসসালামু আলাইকুম। আমি আল-আলিম। আজ আমি আপনাকে কীভাবে সাহায্য করতে পারি?"
            : "As-salamu alaykum. I am Al-Alim. How may I assist you today?"
     }]);
  }, [settings.language]);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Handle File Upload
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result as string;
        // result is "data:image/jpeg;base64,..."
        const [meta, data] = result.split(',');
        const mimeType = meta.split(':')[1].split(';')[0];
        setAttachment({
          data,
          mimeType,
          preview: result
        });
      };
      reader.readAsDataURL(file);
    }
  };

  // Handle Single Turn Voice Recording
  const toggleRecording = async () => {
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      setIsRecording(false);
    } else {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;
        audioChunksRef.current = [];

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) audioChunksRef.current.push(e.data);
        };

        recorder.onstop = async () => {
          setIsLoading(true);
          const blob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
          const reader = new FileReader();
          reader.onloadend = async () => {
             const base64String = (reader.result as string).split(',')[1];
             try {
               const text = await transcribeAudio(base64String, 'audio/webm');
               if (text) setInput(prev => prev + " " + text);
             } catch (e) {
               console.error("Transcription failed", e);
             } finally {
               setIsLoading(false);
             }
          };
          reader.readAsDataURL(blob);
          stream.getTracks().forEach(t => t.stop());
        };

        recorder.start();
        setIsRecording(true);
      } catch (e) {
        alert("Microphone access denied or not available.");
      }
    }
  };

  const handleSend = async () => {
    if ((!input.trim() && !attachment) || isLoading) return;

    const userMsg: ChatMessage = { 
      id: Date.now().toString(), 
      role: 'user', 
      text: input,
      image: attachment?.preview // Store preview for UI
    };
    
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    const currentAttachment = attachment;
    setAttachment(null);
    setIsLoading(true);

    try {
      let model = 'gemini-3-pro-preview';
      let thinking = mode === 'deep';
      
      // If image is attached, force a vision compatible model if not already
      if (currentAttachment) {
        model = 'gemini-3-pro-preview';
        thinking = false; // Usually disable thinking for pure vision tasks unless needed, but 3-pro supports it. Keeping flexible.
      } else if (mode === 'fast') {
        model = 'gemini-flash-lite-latest';
        thinking = false;
      } else if (useSearch) {
        model = 'gemini-2.5-flash';
        thinking = false;
      }

      // Dynamic System Prompt
      const systemPrompt = getSystemPrompt(settings.language);

      // Prepare images format for service
      const images = currentAttachment ? [{
        inlineData: {
          data: currentAttachment.data,
          mimeType: currentAttachment.mimeType
        }
      }] : undefined;

      const response = await generateScholarResponse(
        userMsg.text,
        model,
        systemPrompt,
        useSearch,
        thinking,
        images
      );

      const text = response.text || "Sorry, I could not generate a response.";
      
      const sources: string[] = [];
      if (useSearch && response.candidates?.[0]?.groundingMetadata?.groundingChunks) {
        response.candidates[0].groundingMetadata.groundingChunks.forEach((chunk: any) => {
          if (chunk.web?.uri) {
            sources.push(chunk.web.uri);
          }
        });
      }

      const botMsg: ChatMessage = {
        id: (Date.now() + 1).toString(),
        role: 'model',
        text,
        sources: sources.length > 0 ? sources : undefined
      };

      setMessages(prev => [...prev, botMsg]);

    } catch (error) {
      setMessages(prev => [...prev, {
        id: Date.now().toString(),
        role: 'model',
        text: "Error accessing knowledge base. Please try again."
      }]);
    } finally {
      setIsLoading(false);
    }
  };

  // --- Live Conversation Logic ---
  
  const startLiveSession = async () => {
      setIsLiveMode(true);
      setLiveStatus('connecting');

      try {
        const outputCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
        const inputCtx = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
        
        audioContextRef.current = outputCtx;
        inputContextRef.current = inputCtx;
        
        const outputNode = outputCtx.createGain();
        outputNode.connect(outputCtx.destination);
        
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        
        const sessionPromise = connectLiveSession({
            onopen: () => {
                setLiveStatus('connected');
                // Setup Input Stream
                const source = inputCtx.createMediaStreamSource(stream);
                const scriptProcessor = inputCtx.createScriptProcessor(4096, 1, 1);
                
                scriptProcessor.onaudioprocess = (e) => {
                    const inputData = e.inputBuffer.getChannelData(0);
                    const pcmBlob = createPcmBlob(inputData);
                    
                    sessionPromise.then(session => {
                        session.sendRealtimeInput({ media: pcmBlob });
                    });
                };
                
                source.connect(scriptProcessor);
                scriptProcessor.connect(inputCtx.destination);
            },
            onmessage: async (message: LiveServerMessage) => {
                // Handle Audio Output
                const base64Audio = message.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
                if (base64Audio && outputCtx) {
                    nextStartTimeRef.current = Math.max(nextStartTimeRef.current, outputCtx.currentTime);
                    
                    const audioBuffer = await decodeAudioData(
                        decode(base64Audio),
                        outputCtx,
                        24000,
                        1
                    );
                    
                    const source = outputCtx.createBufferSource();
                    source.buffer = audioBuffer;
                    source.connect(outputNode);
                    source.addEventListener('ended', () => {
                        sourcesRef.current.delete(source);
                    });
                    
                    source.start(nextStartTimeRef.current);
                    nextStartTimeRef.current += audioBuffer.duration;
                    sourcesRef.current.add(source);
                }
                
                // Handle Interruption
                if (message.serverContent?.interrupted) {
                    sourcesRef.current.forEach(s => {
                        s.stop();
                        sourcesRef.current.delete(s);
                    });
                    nextStartTimeRef.current = 0;
                }
            },
            onclose: () => {
                setLiveStatus('disconnected');
            },
            onerror: (e) => {
                console.error("Live API Error", e);
                setLiveStatus('error');
            }
        }, "You are Al-Alim, a helpful Islamic Scholar assistant. Speak naturally in " + settings.language);
        
        sessionPromiseRef.current = sessionPromise;

    } catch (error) {
        console.error("Failed to start session", error);
        setLiveStatus('error');
    }
  };

  const stopLiveSession = async () => {
      if (sessionPromiseRef.current) {
          try {
              const session = await sessionPromiseRef.current;
              session.close();
          } catch(e) { console.error("Error closing session", e)}
      }
      
      sourcesRef.current.forEach(source => source.stop());
      sourcesRef.current.clear();
      
      if (audioContextRef.current) audioContextRef.current.close();
      if (inputContextRef.current) inputContextRef.current.close();
      
      setIsLiveMode(false);
      setLiveStatus('disconnected');
      nextStartTimeRef.current = 0;
  };

  return (
    <div className="flex flex-col h-full bg-stone-50 dark:bg-stone-900 font-arabic transition-colors relative">
      
      {/* LIVE OVERLAY */}
      {isLiveMode && (
         <div className="absolute inset-0 z-50 bg-stone-900 text-white flex flex-col items-center justify-center p-6 backdrop-blur-xl">
             <div className="flex-1 flex flex-col items-center justify-center w-full max-w-md space-y-8">
                 <div className={`w-32 h-32 rounded-full flex items-center justify-center transition-all duration-700 ${liveStatus === 'connected' ? 'bg-emerald-500/20 ring-4 ring-emerald-500/50 animate-pulse' : 'bg-stone-800'}`}>
                    <span className="material-icons text-5xl text-white">graphic_eq</span>
                 </div>
                 
                 <div className="text-center space-y-2">
                     <h3 className="text-2xl font-bold">Live Conversation</h3>
                     <p className="text-stone-400">
                         {liveStatus === 'connecting' && "Connecting to scholar..."}
                         {liveStatus === 'connected' && "Listening..."}
                         {liveStatus === 'error' && "Connection failed. Please try again."}
                     </p>
                 </div>
             </div>
             
             <div className="pb-10 w-full max-w-xs">
                 <button 
                    onClick={stopLiveSession}
                    className="w-full bg-red-500 hover:bg-red-600 text-white py-4 rounded-full font-bold shadow-lg flex items-center justify-center gap-2 transition-transform hover:scale-105"
                 >
                     <span className="material-icons">call_end</span> End Call
                 </button>
             </div>
         </div>
      )}

      {/* Header / Controls */}
      <div className="bg-white dark:bg-stone-800 p-4 border-b border-stone-200 dark:border-stone-700 flex flex-wrap gap-4 items-center justify-between shadow-sm">
        <h2 className="text-xl font-bold text-emerald-800 dark:text-emerald-400 flex items-center gap-2">
          <span>📖</span> {settings.language === 'Bangla' ? 'স্কলার চ্যাট' : 'Scholar Chat'}
        </h2>
        
        <div className="flex items-center gap-2 md:gap-4 text-sm">
           {/* Live Button */}
           <button 
              onClick={startLiveSession}
              className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-gradient-to-r from-red-500 to-pink-500 text-white shadow-md hover:shadow-lg transition-all animate-pulse-slow"
           >
               <span className="material-icons text-sm">headphones</span>
               <span className="hidden md:inline">Live Mode</span>
           </button>

           <div className="h-6 w-px bg-stone-300 dark:bg-stone-600 mx-1"></div>

           <div className="flex bg-stone-100 dark:bg-stone-700 p-1 rounded-lg">
              <button 
                onClick={() => { setMode('deep'); setUseSearch(false); }}
                className={`px-3 py-1.5 rounded-md transition-colors ${mode === 'deep' && !useSearch ? 'bg-emerald-600 text-white shadow' : 'text-stone-600 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-600'}`}
              >
                Thinking
              </button>
              <button 
                onClick={() => { setMode('fast'); setUseSearch(false); }}
                className={`px-3 py-1.5 rounded-md transition-colors ${mode === 'fast' && !useSearch ? 'bg-amber-500 text-white shadow' : 'text-stone-600 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-600'}`}
              >
                Fast
              </button>
           </div>

           <button 
             onClick={() => setUseSearch(!useSearch)}
             className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border ${useSearch ? 'bg-blue-50 border-blue-200 text-blue-700' : 'bg-white dark:bg-stone-800 border-stone-300 dark:border-stone-600 text-stone-600 dark:text-stone-300'}`}
           >
             <span className="material-icons text-lg">search</span>
             <span className="hidden md:inline">{useSearch ? 'On' : 'Off'}</span>
           </button>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-6 bg-stone-50 dark:bg-stone-900">
        {messages.map((msg) => (
          <div key={msg.id} className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div className={`max-w-[95%] md:max-w-[85%] rounded-2xl p-4 md:p-5 shadow-sm ${
              msg.role === 'user' 
                ? 'bg-emerald-700 text-white rounded-br-none' 
                : 'bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-200 rounded-bl-none'
            }`}>
              {/* User Image Attachment */}
              {msg.image && (
                <div className="mb-3">
                  <img src={msg.image} alt="Attached" className="max-w-xs rounded-lg border-2 border-white/20" />
                </div>
              )}

              <div className="prose dark:prose-invert max-w-none whitespace-pre-wrap leading-relaxed font-arabic text-base md:text-lg">
                {msg.text}
              </div>
              
              {/* Sources */}
              {msg.sources && msg.sources.length > 0 && (
                <div className="mt-4 pt-3 border-t border-stone-100 dark:border-stone-700">
                  <p className="text-xs font-semibold text-stone-500 dark:text-stone-400 mb-1">Sources:</p>
                  <ul className="list-disc list-inside text-xs text-blue-600 dark:text-blue-400">
                    {msg.sources.map((src, idx) => (
                      <li key={idx}><a href={src} target="_blank" rel="noopener noreferrer" className="hover:underline truncate block max-w-xs">{src}</a></li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        ))}
        {isLoading && (
          <div className="flex justify-start">
             <div className="bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 p-4 rounded-2xl rounded-bl-none flex items-center gap-3">
               <div className="w-2 h-2 bg-emerald-500 rounded-full animate-bounce"></div>
               <div className="w-2 h-2 bg-emerald-500 rounded-full animate-bounce delay-75"></div>
               <div className="w-2 h-2 bg-emerald-500 rounded-full animate-bounce delay-150"></div>
               <span className="text-sm text-stone-400">
                 {isRecording ? "Listening & Transcribing..." : "Thinking..."}
               </span>
             </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input Area */}
      <div className="p-4 bg-white dark:bg-stone-800 border-t border-stone-200 dark:border-stone-700">
        {/* Attachment Preview */}
        {attachment && (
            <div className="flex items-center gap-2 mb-2 p-2 bg-stone-100 dark:bg-stone-700 rounded-lg w-fit">
                <img src={attachment.preview} alt="preview" className="w-10 h-10 object-cover rounded" />
                <span className="text-xs text-stone-500 dark:text-stone-300">Image attached</span>
                <button onClick={() => setAttachment(null)} className="text-red-500 hover:text-red-700">
                    <span className="material-icons text-sm">close</span>
                </button>
            </div>
        )}

        <div className="max-w-4xl mx-auto flex gap-2 md:gap-3 items-end">
          {/* File Upload Button */}
          <div className="flex-none">
            <input 
                type="file" 
                ref={fileInputRef} 
                onChange={handleFileSelect} 
                accept="image/*" 
                className="hidden" 
            />
            <button 
                onClick={() => fileInputRef.current?.click()}
                className="bg-stone-100 dark:bg-stone-700 hover:bg-stone-200 dark:hover:bg-stone-600 text-stone-600 dark:text-stone-300 rounded-full p-3 w-10 h-10 md:w-12 md:h-12 flex items-center justify-center transition-all"
                title="Attach Image"
            >
                <span className="material-icons text-xl md:text-2xl">attach_file</span>
            </button>
          </div>

           {/* Voice Input Button */}
           <div className="flex-none">
            <button 
                onClick={toggleRecording}
                className={`rounded-full p-3 w-10 h-10 md:w-12 md:h-12 flex items-center justify-center transition-all ${isRecording ? 'bg-red-500 text-white animate-pulse' : 'bg-stone-100 dark:bg-stone-700 hover:bg-stone-200 dark:hover:bg-stone-600 text-stone-600 dark:text-stone-300'}`}
                title="Voice Input"
            >
                <span className="material-icons text-xl md:text-2xl">{isRecording ? 'stop' : 'mic'}</span>
            </button>
          </div>

          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
                if(e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                }
            }}
            placeholder="Ask a question..."
            rows={1}
            className="flex-1 border border-stone-300 dark:border-stone-600 rounded-2xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-emerald-500 bg-stone-50 dark:bg-stone-900 text-stone-900 dark:text-stone-100 placeholder-stone-400 resize-none min-h-[44px] md:min-h-[50px] max-h-[120px]"
          />
          
          <button 
            onClick={handleSend}
            disabled={(!input.trim() && !attachment) || isLoading}
            className="bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-full p-3 w-10 h-10 md:w-12 md:h-12 flex items-center justify-center transition-all shadow-lg flex-none"
          >
            <span className="material-icons text-xl md:text-2xl">send</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default ScholarChat;