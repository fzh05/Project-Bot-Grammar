/** app.js
 * Modular React version for mobile UX. 
 * Designed to be used with <script type="text/babel" src="app.js"></script>
 * Requires React & ReactDOM loaded globally (same as original).
 *
 * Improvements included:
 * - Mobile touch targets & accessible labels
 * - Swipe up to open history (touch handling)
 * - Keyboard shortcut: Ctrl+Enter to analyze
 * - Service worker registration snippet (optional) for PWA-like feel
 * - Clearer loading & error handling
 */

const { useState, useEffect, useRef } = React;

/* ---------- small helper: safe localStorage ---------- */
const storage = {
  get(k){ try { return JSON.parse(localStorage.getItem(k)); } catch(e){ return null; } },
  set(k,v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} },
  remove(k){ localStorage.removeItem(k); }
};

/* ---------- Micro UX helpers ---------- */
const wait = (ms) => new Promise(r => setTimeout(r, ms));

/* ---------- simplified Gemini service wrapper (same interface) ---------- */
const geminiService = {
  analyze: async (apiKey, text, dialect, targetLang) => {
    // In production this calls your API. For local dev we emulate a response when key equals "demo".
    if (!apiKey) throw new Error('Missing API key');
    if (apiKey === 'demo') {
      // fake but plausible response so UX can be tested offline
      await wait(500);
      return {
        originalText: text,
        correctedText: text.replace(/\bi\b/g, 'I'),
        correctnessPercentage: Math.max(50, 100 - Math.min(45, text.split(' ').filter(w => w.match(/[A-Z]/) === null).length)),
        cefrLevel: 'B1',
        ieltsEstimate: '6.0',
        mistakes: text.length>3 ? [{ mistake: 'i write good', explanation: 'Use uppercase I for pronoun. Explanation in target language.', suggestion: 'I write well' }] : [],
        improvements: ['Try: "I can write well."', 'You could say: "I write clearly and correctly."']
      };
    }

    // Real call (kept minimal): uses fetch and expects the same JSON wrapper as your HTML did.
    const prompt = `...`; // (we assume your server builds the real prompt)
    const url = `https://your-proxy-server.example.com/gemini?key=${encodeURIComponent(apiKey)}`;
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, dialect, targetLang })
    });
    if (!resp.ok) {
      const err = await resp.json().catch(()=>({message:'Unknown error'}));
      throw new Error(err?.message || `API ${resp.status}`);
    }
    const json = await resp.json();
    return json;
  }
};

/* ---------- Small UI parts ---------- */
function Icon({ name, className='' }){
  // minimal icon fallback
  const styles = `display:inline-block; width:1em; height:1em;`;
  switch(name){
    case 'mic': return <span aria-hidden style={{...{fontSize:20}}} className={className}>🎤</span>;
    case 'speaker': return <span className={className}>🔊</span>;
    case 'loading': return <span className={className}>⏳</span>;
    default: return <span className={className}>•</span>;
  }
}

/* ---------- Score Circle: lightweight SVG ---------- */
function ScoreCircle({ score }){
  const size = 96;
  const stroke = 8;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (score / 100) * c;
  let strokeColor = '#10b981';
  if (score < 75) strokeColor = '#f59e0b';
  if (score < 50) strokeColor = '#ef4444';
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="score-circle" role="img" aria-label={`Accuracy ${score} percent`}>
      <circle cx={size/2} cy={size/2} r={r} stroke="#e6eaf6" strokeWidth={stroke} fill="none" />
      <circle cx={size/2} cy={size/2} r={r} stroke={strokeColor} strokeWidth={stroke} fill="none"
        strokeDasharray={c} strokeDashoffset={offset} strokeLinecap="round" transform={`rotate(-90 ${size/2} ${size/2})`} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" fontSize="18" fontWeight="700" fill={strokeColor}>
        {score}%
      </text>
    </svg>
  );
}

/* ---------- Mistake Card ---------- */
function MistakeCard({ m, dialect }){
  const speak = (text) => {
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = dialect;
      speechSynthesis.speak(u);
    } catch(e){}
  };
  return (
    <div className="mistake-card" role="article" aria-label={`mistake ${m.mistake}`}>
      <div style={{display:'flex',gap:10,alignItems:'center',marginBottom:6}}>
        <div style={{flex:1}}>
          <div className="wrong" style={{display:'inline-block',marginRight:8}}>{m.mistake}</div>
          <span style={{marginLeft:6}} className="kv">→</span>
          <div className="corr" style={{display:'inline-block',marginLeft:8}}>{m.suggestion}</div>
        </div>
        <button onClick={()=>speak(m.suggestion)} aria-label="play suggestion" title="Play">{<Icon name="speaker" />}</button>
      </div>
      <div className="small">{m.explanation}</div>
    </div>
  );
}

/* ---------- App ---------- */
function App(){
  const [theme, setTheme] = useState(storage.get('ui_theme') || 'dark');
  const [dialect, setDialect] = useState('en-US');
  const [targetLang, setTargetLang] = useState('en');
  const [inputMode, setInputMode] = useState('type');
  const [textInput, setTextInput] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [error, setError] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState(storage.get('practiceHistory') || []);
  const [apiKey, setApiKey] = useState(storage.get('gemini_api_key') || '');
  const recognitionRef = useRef(null);
  const touchStartY = useRef(null);

  // theme apply
  useEffect(()=> {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    storage.set('ui_theme', theme);
  }, [theme]);

  // keyboard shortcut (Ctrl/Cmd + Enter to analyze)
  useEffect(()=> {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleAnalyze();
      }
      if (e.key === 'Escape') {
        setHistoryOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return ()=> window.removeEventListener('keydown', onKey);
  }, [textInput, apiKey, targetLang, dialect]);

  // speech recognition init (progressive enhancement)
  useEffect(()=> {
    if (!('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = dialect;
    rec.onresult = (ev) => {
      let final = '';
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        if (ev.results[i].isFinal) final += ev.results[i][0].transcript + ' ';
      }
      if (final.trim()) {
        setTextInput(t => (t ? t + ' ' + final : final).trim());
        handleStopRecording();
        handleAnalyze(final.trim());
      }
    };
    rec.onerror = (e) => { console.warn('Speech err', e); setIsRecording(false); setError('Microphone error'); };
    recognitionRef.current = rec;
    return ()=> { try { rec.stop(); } catch(e){} };
  }, [dialect]);

  // touch gesture: swipe up to open history
  useEffect(()=> {
    const onTouchStart = (e) => {
      touchStartY.current = e.touches?.[0]?.clientY || null;
    };
    const onTouchEnd = (e) => {
      if (!touchStartY.current) return;
      const endY = e.changedTouches?.[0]?.clientY || null;
      if (!endY) return;
      const dy = touchStartY.current - endY;
      if (dy > 80) { // swipe up
        setHistoryOpen(true);
      } else if (dy < -80) {
        setHistoryOpen(false);
      }
      touchStartY.current = null;
    };
    window.addEventListener('touchstart', onTouchStart, {passive:true});
    window.addEventListener('touchend', onTouchEnd, {passive:true});
    return ()=> {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, []);

  const handleStartRecording = () => {
    if (!recognitionRef.current) { setError('Speech recognition not available'); return; }
    try {
      setTextInput('');
      setIsRecording(true);
      recognitionRef.current.start();
    } catch(e){ console.warn(e); setError('Could not start microphone'); }
  };
  const handleStopRecording = () => {
    try { recognitionRef.current?.stop(); } catch(e){}
    setIsRecording(false);
  };

  const handleAnalyze = async (overrideText) => {
    const text = (overrideText ?? textInput).trim();
    if (!text) return;
    if (!apiKey) {
      setError('Please set your API key (or use "demo")');
      return;
    }
    setIsAnalyzing(true);
    setError(null);
    setAnalysis(null);
    try {
      const res = await geminiService.analyze(apiKey, text, dialect, targetLang);
      const record = { ...res, id: Date.now(), timestamp: Date.now() };
      setAnalysis(record);
      const newHist = [record, ...history].slice(0, 30);
      setHistory(newHist);
      storage.set('practiceHistory', newHist);
    } catch(err){
      setError(err.message || 'Analysis failed');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const clearHistory = () => { setHistory([]); storage.remove('practiceHistory'); };

  // small service worker registration for PWA-like behavior (optional)
  useEffect(()=> {
    if ('serviceWorker' in navigator && !window.__SW_REGISTERED) {
      navigator.serviceWorker.register('/sw.js').then(()=>{ window.__SW_REGISTERED = true; console.log('SW registered'); }).catch(()=>{});
    }
  }, []);

  return (
    <div className="app-shell">
      <header className="header">
        <div className="brand">
          <div className="logo">🐋</div>
          <div>
            <div style={{fontWeight:700}}>Biyooshi Language Bot</div>
            <div className="kv">Practice English — instant feedback</div>
          </div>
        </div>

        <div style={{display:'flex',gap:8,alignItems:'center'}}>
          <button onClick={()=>setHistoryOpen(true)} aria-label="open history" title="History" className="glass-panel" style={{padding:8,borderRadius:10}}>History</button>
          <button onClick={()=>setTheme(t => t === 'dark' ? 'light' : 'dark')} aria-label="toggle theme" className="glass-panel" style={{padding:8,borderRadius:10}}>{theme === 'dark' ? '🌙' : '☀️'}</button>
        </div>
      </header>

      <main>
        <section className="glass-panel" style={{marginBottom:12}}>
          <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:8}}>
            <div>
              <label className="small">Dialect</label>
              <div>
                <select value={dialect} onChange={e=>setDialect(e.target.value)} aria-label="choose dialect">
                  <option value="en-US">American English</option>
                  <option value="en-GB">British English</option>
                </select>
              </div>
            </div>

            <div style={{textAlign:'right'}}>
              <label className="small">Translate to</label>
              <div>
                <select value={targetLang} onChange={e=>setTargetLang(e.target.value)} aria-label="translate to">
                  <option value="en">English (none)</option>
                  <option value="id">Indonesian</option>
                  <option value="es">Spanish</option>
                  <option value="fr">French</option>
                </select>
              </div>
            </div>
          </div>

          <div className="input-area" style={{marginTop:12}}>
            {inputMode === 'type' ? (
              <>
                <textarea
                  className="text-input"
                  placeholder="Type a sentence here..."
                  value={textInput}
                  onChange={e=>setTextInput(e.target.value)}
                  aria-label="text input"
                />
                <button className="btn-cta" onClick={()=>handleAnalyze()} disabled={!textInput.trim() || isAnalyzing}>
                  {isAnalyzing ? <><Icon name="loading" /> Analyzing…</> : 'Analyze Text'}
                </button>
              </>
            ) : (
              <div style={{display:'flex',flexDirection:'column',alignItems:'center',gap:12,padding:'18px 0'}}>
                <button
                  className={`mic-button ${isRecording ? 'recording' : 'idle'}`}
                  onClick={()=> isRecording ? handleStopRecording() : handleStartRecording()}
                  aria-pressed={isRecording}
                  aria-label="Start or stop recording"
                >
                  <Icon name="mic" />
                </button>
                <div className="small center">{isRecording ? 'Listening…' : 'Tap to speak'}</div>
              </div>
            )}

            <div style={{display:'flex',gap:8,alignItems:'center',marginTop:8}}>
              <button className="glass-panel" onClick={()=>setInputMode('type')} aria-pressed={inputMode==='type'}>Type</button>
              <button className="glass-panel" onClick={()=>setInputMode('speak')} aria-pressed={inputMode==='speak'}>Speak</button>

              <div style={{marginLeft:'auto',display:'flex',gap:8}}>
                <input
                  type="password"
                  placeholder="API Key (or 'demo')"
                  value={apiKey}
                  onChange={e=>{ setApiKey(e.target.value); storage.set('gemini_api_key', e.target.value); }}
                  aria-label="api key"
                  style={{padding:'8px 10px',borderRadius:10}}
                />
              </div>
            </div>
          </div>
        </section>

        {error && <div className="result-card" style={{border:`1px solid rgba(239,68,68,0.12)`, background:'rgba(255,240,240,0.8)', marginBottom:10}} role="alert">{error}</div>}

        {analysis && (
          <div className="result-grid fade-in-up">
            <div className="result-card center">
              <div style={{fontWeight:700,marginBottom:8}}>Accuracy</div>
              <ScoreCircle score={analysis.correctnessPercentage} />
              <div style={{display:'flex',gap:8,justifyContent:'center',marginTop:10}}>
                {analysis.cefrLevel && <div className="glass-panel" style={{padding:'6px 10px',borderRadius:8}}>{analysis.cefrLevel}</div>}
                {analysis.ieltsEstimate && <div className="glass-panel" style={{padding:'6px 10px',borderRadius:8}}>{analysis.ieltsEstimate}</div>}
              </div>
            </div>

            <div className="result-card">
              <div style={{marginBottom:6}}>
                <div className="kv">You said</div>
                <div style={{fontWeight:700, fontStyle:'italic', marginTop:4}}>“{analysis.originalText}”</div>
              </div>

              <div style={{marginTop:12}}>
                <div className="kv">Correction</div>
                <div style={{fontSize:16, fontWeight:700, color:'#059669', marginTop:6}}>“{analysis.correctedText}”</div>
              </div>

              {analysis.mistakes && analysis.mistakes.length>0 && (
                <div style={{marginTop:12}}>
                  <div className="kv" style={{marginBottom:8}}>Breakdown</div>
                  <div style={{display:'grid',gap:10}}>
                    {analysis.mistakes.map((m,i)=><MistakeCard key={i} m={m} dialect={dialect} />)}
                  </div>
                </div>
              )}

              {analysis.improvements && analysis.improvements.length>0 && (
                <div style={{marginTop:12}}>
                  <div className="kv">Other ways to say it</div>
                  <ul className="improvement-list" style={{marginTop:8}}>
                    {analysis.improvements.map((s,i)=><li key={i}>“{s}”</li>)}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}

        <div style={{marginTop:16, textAlign:'center'}} className="kv">Unlimited practice • Tip: press <strong>Ctrl/Cmd + Enter</strong> to analyze</div>
      </main>

      {/* History panel */}
      <aside className={`history-panel ${historyOpen ? 'open' : ''}`} aria-hidden={!historyOpen} role="dialog" aria-label="Practice history">
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',marginBottom:8}}>
          <div style={{fontWeight:700}}>Recent Sessions</div>
          <div style={{display:'flex',gap:8}}>
            <button onClick={()=>setHistoryOpen(false)} className="glass-panel">Close</button>
            <button onClick={clearHistory} className="glass-panel" aria-label="clear history">Clear</button>
          </div>
        </div>

        {history.length===0 ? (
          <div className="kv center" style={{padding:20}}>No history yet. Try saying or typing a sentence.</div>
        ) : (
          history.map(it => (
            <div key={it.id} className="history-item" role="article">
              <div style={{width:46,height:46,borderRadius:10,background:'#eef2ff',display:'flex',alignItems:'center',justifyContent:'center',fontWeight:700}}>{it.correctnessPercentage}%</div>
              <div style={{flex:1}}>
                <div style={{fontSize:12,color:'#6b7280'}}>{new Date(it.timestamp).toLocaleString()}</div>
                <div style={{fontWeight:700, marginTop:4}}>{it.correctedText}</div>
                <div className="small" style={{marginTop:6}}>{it.originalText}</div>
              </div>
            </div>
          ))
        )}
      </aside>

      <footer style={{marginTop:18, textAlign:'center'}} className="kv">Powered by Gemini — Designed for quick practice</footer>
    </div>
  );
}

/* mount */
const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(<App />);
