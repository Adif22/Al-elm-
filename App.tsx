import React, { useState, useEffect } from 'react';
import Sidebar from './components/Sidebar';
import Dashboard from './components/Dashboard';
import ScholarChat from './components/ScholarChat';
import QuranBrowser from './components/QuranBrowser';
import HadithBrowser from './components/HadithBrowser';
import TafsirReader from './components/TafsirReader';
import LoginScreen from './components/LoginScreen';
import { AppView, UI_TRANSLATIONS, Language } from './types';
import { useApp } from './contexts/AppContext';

const App: React.FC = () => {
  const { isLoggedIn, settings } = useApp();
  const [activeView, setActiveView] = useState<AppView>(AppView.DASHBOARD);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const t = UI_TRANSLATIONS[settings.language];

  // Handle Dark Mode Class on Body/HTML
  useEffect(() => {
    if (settings.theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [settings.theme]);

  // Handle RTL/LTR based on Language
  useEffect(() => {
    const isRtl = settings.language === Language.ARABIC || settings.language === Language.URDU;
    document.documentElement.dir = isRtl ? 'rtl' : 'ltr';
    document.documentElement.lang = settings.language === Language.ARABIC ? 'ar' : 'en';
  }, [settings.language]);

  // Close sidebar on route change for mobile
  useEffect(() => {
    setIsSidebarOpen(false);
  }, [activeView]);

  if (!isLoggedIn) {
    return <LoginScreen />;
  }

  const renderView = () => {
    switch (activeView) {
      case AppView.DASHBOARD:
        return <Dashboard setActiveView={setActiveView} />;
      case AppView.SCHOLAR_CHAT:
        return <ScholarChat />;
      case AppView.QURAN:
        return <QuranBrowser />;
      case AppView.HADITH:
        return <HadithBrowser />;
      case AppView.TAFSIR:
        return <TafsirReader />;
      default:
        return <Dashboard setActiveView={setActiveView} />;
    }
  };

  return (
    <div className={`flex h-screen w-screen overflow-hidden bg-stone-50 dark:bg-stone-900 font-arabic transition-colors`}>
      {/* Mobile Backdrop */}
      {isSidebarOpen && (
        <div 
          className="fixed inset-0 bg-black/50 z-40 md:hidden backdrop-blur-sm"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Sidebar - Fixed on mobile, static on desktop */}
      <Sidebar 
        activeView={activeView} 
        setActiveView={setActiveView} 
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
      />

      <main className="flex-1 flex flex-col h-full relative w-full overflow-hidden">
         {/* Mobile Header */}
         <div className="md:hidden bg-emerald-900 text-emerald-50 p-4 flex items-center justify-between shadow-md z-30 shrink-0">
            <div className="flex items-center gap-3">
              <button 
                onClick={() => setIsSidebarOpen(true)}
                className="p-1 hover:bg-emerald-800 rounded"
              >
                <span className="material-icons">menu</span>
              </button>
              <h1 className="font-bold text-lg text-amber-400">{t.appTitle}</h1>
            </div>
         </div>

         {/* Content Area - Full width by default */}
         <div className="flex-1 overflow-hidden relative">
            {renderView()}
         </div>
      </main>
      
      {/* Google Material Icons CDN */}
      <link href="https://fonts.googleapis.com/icon?family=Material+Icons" rel="stylesheet" />
    </div>
  );
};

export default App;