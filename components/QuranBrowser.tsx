import React, { useState } from 'react';
import { generateScholarResponse } from '../services/geminiService';
import { useApp } from '../contexts/AppContext';
import { Language } from '../types';

// Data for visual grid
const SURAHS = Array.from({ length: 114 }, (_, i) => i + 1);
const COMMON_SURAHS: Record<number, {en: string, bn: string, ar: string}> = {
    1: {en: "Al-Fatiha", bn: "আল-ফাতিহা", ar: "الفاتحة"},
    2: {en: "Al-Baqarah", bn: "আল-বাকারা", ar: "البقرة"},
    3: {en: "Ali 'Imran", bn: "আলে-ইমরান", ar: "آل عمران"},
    4: {en: "An-Nisa", bn: "আন-নিসা", ar: "النساء"},
    5: {en: "Al-Ma'idah", bn: "আল-মায়িদাহ", ar: "المائدة"},
    18: {en: "Al-Kahf", bn: "আল-কাহফ", ar: "الكهف"},
    36: {en: "Ya-Sin", bn: "ইয়াসিন", ar: "يس"},
    55: {en: "Ar-Rahman", bn: "আর-রহমান", ar: "الرحمن"},
    67: {en: "Al-Mulk", bn: "আল-মুলক", ar: "الملك"},
    112: {en: "Al-Ikhlas", bn: "আল-ইখলাস", ar: "الإخلاص"},
    113: {en: "Al-Falaq", bn: "আল-ফালাক", ar: "الفلق"},
    114: {en: "An-Nas", bn: "আন-নাস", ar: "الناس"}
};

const QuranBrowser: React.FC = () => {
    const { settings } = useApp();
    const [activeSurah, setActiveSurah] = useState<number | null>(null);
    const [content, setContent] = useState<string>('');
    const [isLoading, setIsLoading] = useState(false);

    const fetchSurah = async (number: number) => {
        setIsLoading(true);
        setActiveSurah(number);
        setContent(''); // clear previous content
        
        try {
            const prompt = `Fetch the full content of Surah number ${number}. 
            Provide it in a beautiful, readable format. 
            For each verse:
            1. Arabic Text (make it large and clear).
            2. ${settings.language} Translation.
            3. Brief footnote or explanation if necessary.
            Use Markdown formatting.`;
            
            const response = await generateScholarResponse(prompt, 'gemini-2.5-flash', "You are a Quran presenter. Output clean Markdown.");
            setContent(response.text || "Could not load Surah content.");
        } catch (e) {
            setContent("Error loading content. Please try again.");
        } finally {
            setIsLoading(false);
        }
    };

    const handleBack = () => {
        setActiveSurah(null);
        setContent('');
    };

    const getSurahName = (num: number) => {
        const names = COMMON_SURAHS[num];
        if (!names) return `Surah ${num}`;
        
        if (settings.language === Language.BANGLA) return names.bn;
        if (settings.language === Language.ARABIC) return names.ar;
        return names.en;
    };

    return (
        <div className="h-full bg-stone-50 dark:bg-stone-900 overflow-y-auto font-arabic p-6">
            <div className="max-w-6xl mx-auto">
                {/* Header */}
                <div className="flex items-center justify-between mb-8">
                    <h2 className="text-3xl font-bold text-emerald-900 dark:text-emerald-400">
                        {settings.language === Language.BANGLA ? 'আল-কুরআনুল কারীম' : 
                         settings.language === Language.ARABIC ? 'القرآن الكريم' : 'The Holy Quran'}
                    </h2>
                    {activeSurah && (
                         <button 
                            onClick={handleBack}
                            className="flex items-center gap-2 text-stone-600 dark:text-stone-300 hover:text-emerald-600"
                         >
                             <span className="material-icons rtl:rotate-180">arrow_back</span>
                             Back to Index
                         </button>
                    )}
                </div>

                {/* Content View */}
                {activeSurah ? (
                    <div className="bg-white dark:bg-stone-800 rounded-3xl shadow-lg border border-stone-200 dark:border-stone-700 min-h-[600px] p-8 relative">
                        {/* Paper texture */}
                        <div className="absolute inset-0 opacity-5 pointer-events-none bg-[url('https://www.transparenttextures.com/patterns/paper.png')] rounded-3xl"></div>
                        
                        <div className="relative z-10 max-w-4xl mx-auto">
                            <h3 className="text-4xl text-center font-arabic text-emerald-800 dark:text-emerald-300 mb-8 pb-4 border-b border-stone-200 dark:border-stone-600">
                                {getSurahName(activeSurah)}
                            </h3>
                            
                            {isLoading ? (
                                <div className="space-y-12 animate-pulse mt-12">
                                    {[1,2,3].map(i => (
                                        <div key={i} className="flex flex-col gap-4">
                                            <div className="h-8 bg-stone-200 dark:bg-stone-700 rounded w-full"></div>
                                            <div className="h-4 bg-stone-200 dark:bg-stone-700 rounded w-3/4 self-end"></div>
                                            <div className="h-4 bg-stone-200 dark:bg-stone-700 rounded w-2/3"></div>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className="prose prose-lg dark:prose-invert max-w-none font-arabic leading-loose">
                                     <div dangerouslySetInnerHTML={{ __html: content.replace(/\n/g, '<br/>') }} />
                                </div>
                            )}
                        </div>
                    </div>
                ) : (
                    /* Index Grid View */
                    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-4">
                        {SURAHS.map((num) => (
                            <button
                                key={num}
                                onClick={() => fetchSurah(num)}
                                className="bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl p-6 hover:shadow-lg hover:border-emerald-500 transition-all group flex flex-col items-center justify-center text-center gap-2 h-32"
                            >
                                <span className="w-8 h-8 rounded-full bg-stone-100 dark:bg-stone-700 text-emerald-600 dark:text-emerald-400 font-bold flex items-center justify-center text-sm group-hover:bg-emerald-600 group-hover:text-white transition-colors">
                                    {num}
                                </span>
                                <span className="font-semibold text-stone-800 dark:text-stone-200 group-hover:text-emerald-700 dark:group-hover:text-emerald-400">
                                    {getSurahName(num)}
                                </span>
                            </button>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

export default QuranBrowser;