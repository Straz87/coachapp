export type ProgramSection = {
  title: string;
  duration: string;
  lines: string[];
};

export type ProgramSession = {
  id: string;
  date: string;
  week: number;
  domain: string;
  title: string;
  duration: string;
  notes?: string;
  sections: ProgramSection[];
};

export const crossfitOpenMonth1 = {
  title: "CrossFit Open Preparation",
  subtitle: "Preparazione specifica per gli Open",
  startDate: "2026-12-28",
  weekLabels: [
    "28 dic – 3 gen 2027",
    "4 – 10 gennaio 2027",
    "11 – 17 gennaio 2027",
    "18 – 24 gennaio 2027",
  ],
  goals: [
    { label: "Aumentare la forza generale", done: true },
    { label: "Migliorare le skill ginniche", done: true },
    { label: "Incrementare la capacità di lavoro (metcon)", done: false },
    { label: "Arrivare pronti agli Open", done: false },
  ],
  sessions: [
    {
      id: "s1", date: "2026-12-28", week: 1, domain: "W · Single", title: "Strength – Squat & Press", duration: "65–70 min", sections: [
        { title: "Warm-up", duration: "8 min", lines: ["20 cal Row", "10 Snow Angel", "10 Inchworm", "10 Spiderman Rotation"] },
        { title: "Strength", duration: "20 min", lines: ["Back Squat 5×5", "Bench Press 4×8 · eccentrica 2\"", "Shoulder Press manubri 3×8"] },
        { title: "Accessori", duration: "12 min", lines: ["Curl bilanciere 3×10", "Face Pull 3×15"] },
        { title: "Defaticamento", duration: "3–5 min", lines: ["Mobilità generale"] },
      ],
    },
    {
      id: "s2", date: "2026-12-30", week: 1, domain: "G → M · Double", title: "Gymnastics + SkiErg", duration: "60–65 min", sections: [
        { title: "Warm-up", duration: "8 min", lines: ["3′ SkiErg", "Scapular Pull-up", "Hollow to Arch", "Mobilità spalle"] },
        { title: "Pre-WOD Gymnastics", duration: "10 min", lines: ["3×8 Kip Swing", "3×5 Toes to Bar controllati"] },
        { title: "Pre-WOD Monostructural", duration: "8 min", lines: ["SkiErg 3×200 m progressivi", "Recupero 60–90\""] },
        { title: "WOD · 5 rounds", duration: "15 min cap", lines: ["10 Toes to Bar", "300 m SkiErg"] },
        { title: "Defaticamento", duration: "5 min", lines: [] },
      ],
    },
    {
      id: "s3", date: "2027-01-01", week: 1, domain: "W → G → M · Triple", title: "Clean + Burpees + Run", duration: "60–65 min", sections: [
        { title: "Warm-up", duration: "8 min", lines: ["3′ corsa", "Mobilità anche e caviglie", "Air Squat", "Good Morning PVC"] },
        { title: "Pre-WOD Weightlifting", duration: "8 min", lines: ["Tall Clean 2×3 @40–45%", "Hang Power Clean 3×2 @55–60%"] },
        { title: "Pre-WOD Gymnastics", duration: "5 min", lines: ["2×5 Burpees", "2×5 Bar Facing Burpees"] },
        { title: "Pre-WOD Monostructural", duration: "5 min", lines: ["3×100 m corsa progressiva"] },
        { title: "WOD · 4 rounds", duration: "16 min cap", lines: ["6 Power Clean @60%", "8 Bar Facing Burpees", "200 m Run"] },
        { title: "Defaticamento", duration: "5 min", lines: [] },
      ],
    },
    {
      id: "s4", date: "2027-01-04", week: 2, domain: "M · Single", title: "Running intervals", duration: "60–65 min", sections: [
        { title: "Warm-up", duration: "10 min", lines: ["8′ corsa progressiva", "2′ mobilità dinamica"] },
        { title: "Preparazione", duration: "5 min", lines: ["Skip A", "Calciata", "2 accelerazioni da 50 m"] },
        { title: "Main work", duration: "35 min", lines: ["5×5 min corsa a RPE 7", "Recupero 2′ jogging", "8′ corsa facile in Z2"] },
        { title: "Defaticamento", duration: "5 min", lines: [] },
      ],
    },
    {
      id: "s5", date: "2027-01-06", week: 2, domain: "W → G · Double", title: "Power Clean + Pull-up", duration: "60–65 min", sections: [
        { title: "Warm-up", duration: "8 min", lines: ["3′ Row", "Mobilità polsi e spalle", "PVC Pass Through", "Air Squat"] },
        { title: "Pre-WOD Weightlifting", duration: "10 min", lines: ["Tall Clean 3×3 @45–50%", "Hang Power Clean 3×2 @60%", "2 singole @65%"] },
        { title: "Pre-WOD Gymnastics", duration: "8 min", lines: ["Scapular Pull-up 2×8", "Pull-up tecnici 3×4"] },
        { title: "WOD · 5 rounds", duration: "14 min cap", lines: ["5 Hang Power Clean @60–65%", "8 Pull-up"] },
        { title: "Defaticamento", duration: "5 min", lines: [] },
      ],
    },
    {
      id: "s6", date: "2027-01-08", week: 2, domain: "M → W → G · Triple", title: "DB Snatch + Box Jump + Row", duration: "60–65 min", sections: [
        { title: "Warm-up", duration: "8 min", lines: ["3′ Bike", "Mobilità spalle e caviglie", "PVC Snatch Grip"] },
        { title: "Pre-WOD Monostructural", duration: "5 min", lines: ["3×150 m Row progressivi"] },
        { title: "Pre-WOD Weightlifting", duration: "7 min", lines: ["DB Snatch 3×5 per lato · carico leggero"] },
        { title: "Pre-WOD Gymnastics", duration: "5 min", lines: ["3×5 Box Jump Over"] },
        { title: "WOD · AMRAP", duration: "12 min", lines: ["8 DB Snatch alternati", "8 Box Jump Over", "200 m Row"] },
        { title: "Defaticamento", duration: "5 min", lines: [] },
      ],
    },
    {
      id: "s7", date: "2027-01-11", week: 3, domain: "G · Single", title: "Gymnastics skill & strength", duration: "60–65 min", sections: [
        { title: "Warm-up", duration: "10 min", lines: ["Mobilità polsi e spalle", "Scapular Push-up", "Scapular Pull-up", "Hollow Hold"] },
        { title: "Skill", duration: "15 min", lines: ["Handstand Hold 4×20–30\"", "Wall Walk 3×3"] },
        { title: "Strength", duration: "12 min", lines: ["Strict Pull-up 5×4", "Recupero 90\""] },
        { title: "Skill volume", duration: "15 min", lines: ["Toes to Bar 4×6", "Hollow Rock 3×15"] },
        { title: "Defaticamento", duration: "5 min", lines: [] },
      ],
    },
    {
      id: "s8", date: "2027-01-13", week: 3, domain: "W → M · Double", title: "Squat Clean + SkiErg", duration: "65–70 min", sections: [
        { title: "Warm-up", duration: "8 min", lines: ["3′ SkiErg", "Mobilità anche, caviglie e polsi", "PVC Front Squat"] },
        { title: "Pre-WOD Weightlifting", duration: "12 min", lines: ["Tall Clean 3×3 @50–55%", "Hang Squat Clean 3×2 @60–65%", "Squat Clean 2×1 @70%"] },
        { title: "Pre-WOD Monostructural", duration: "8 min", lines: ["3×200 m SkiErg", "Recupero 90\""] },
        { title: "WOD · 5 rounds", duration: "18 min cap", lines: ["4 Squat Clean @70–75%", "300 m SkiErg"] },
        { title: "Defaticamento", duration: "5 min", lines: [] },
      ],
    },
    {
      id: "s9", date: "2027-01-15", week: 3, domain: "G → W → M · Triple", title: "Deadlift + Toes to Bar + Row", duration: "60–65 min", sections: [
        { title: "Warm-up", duration: "8 min", lines: ["3′ Row", "Mobilità anche e dorsali", "Good Morning PVC"] },
        { title: "Pre-WOD Gymnastics", duration: "5 min", lines: ["3×5 Toes to Bar oppure Knee Raise"] },
        { title: "Pre-WOD Weightlifting", duration: "8 min", lines: ["Deadlift 3×5 @40–50%", "Focus sulla posizione iniziale"] },
        { title: "Pre-WOD Monostructural", duration: "5 min", lines: ["3×150 m Row progressivi"] },
        { title: "WOD · 5 rounds", duration: "16 min cap", lines: ["5 Deadlift @65%", "10 Toes to Bar", "250 m Row"] },
        { title: "Defaticamento", duration: "5 min", lines: [] },
      ],
    },
    {
      id: "s10", date: "2027-01-18", week: 4, domain: "W · Single", title: "Deadlift & Press", duration: "65–70 min", sections: [
        { title: "Warm-up", duration: "8 min", lines: ["20 cal Row", "10 Snow Angel", "10 Inchworm", "10 Spiderman Rotation"] },
        { title: "Strength", duration: "30 min", lines: ["Deadlift 5×3 @RPE 7", "Strict Shoulder Press 4×6", "Dumbbell Bench Press 3×10"] },
        { title: "Accessori", duration: "12 min", lines: ["Triceps Pushdown 3×12", "Face Pull 3×15"] },
        { title: "Defaticamento", duration: "5 min", lines: [] },
      ],
    },
    {
      id: "s11", date: "2027-01-20", week: 4, domain: "G → M · Double", title: "Pull-up + Run", duration: "60–65 min", sections: [
        { title: "Warm-up", duration: "8 min", lines: ["3′ corsa", "Mobilità spalle", "Scapular Pull-up", "Air Squat"] },
        { title: "Pre-WOD Gymnastics", duration: "10 min", lines: ["Pull-up 3×5", "Knee Raise o Toes to Bar 3×6"] },
        { title: "Pre-WOD Monostructural", duration: "8 min", lines: ["3×150 m Run progressivi"] },
        { title: "WOD · 4 rounds", duration: "12 min cap", lines: ["10 Pull-up", "200 m Run"] },
        { title: "Defaticamento", duration: "5 min", lines: [] },
      ],
    },
    {
      id: "s12", date: "2027-01-22", week: 4, domain: "W → G → M · Triple", title: "Thruster + Pull-up + Run", duration: "60–65 min", sections: [
        { title: "Warm-up", duration: "8 min", lines: ["3′ Bike", "Mobilità spalle e caviglie", "PVC Thruster"] },
        { title: "Pre-WOD Weightlifting", duration: "8 min", lines: ["Thruster 3×5 con bilanciere leggero e progressione"] },
        { title: "Pre-WOD Gymnastics", duration: "5 min", lines: ["3×5 Pull-up"] },
        { title: "Pre-WOD Monostructural", duration: "5 min", lines: ["3×100 m Run progressivi"] },
        { title: "WOD · AMRAP", duration: "15 min", lines: ["6 Thruster · 35/25 kg", "8 Pull-up", "200 m Run"] },
        { title: "Defaticamento", duration: "5 min", lines: [] },
      ],
    },
  ] satisfies ProgramSession[],
};
