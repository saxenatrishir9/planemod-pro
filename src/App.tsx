import { AircraftScene } from './scene/AircraftScene.tsx';
import { AlertBadges } from './ui/AlertBadges.tsx';
import { AnalyticsDeck } from './ui/AnalyticsDeck.tsx';
import { InputSidebar } from './ui/InputSidebar.tsx';

export function App() {
  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#090d16] text-slate-100">
      {/* Left 4-Tab Engineering Input Sidebar */}
      <InputSidebar />

      {/* Center 3D Hangar Viewport + Bottom Analytics Deck */}
      <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
        <main className="relative min-h-0 flex-1">
          <AlertBadges />
          <AircraftScene />
        </main>
        <AnalyticsDeck />
      </div>
    </div>
  );
}

export default App;
