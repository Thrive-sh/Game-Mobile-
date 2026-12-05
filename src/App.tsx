import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  Camera,
  Check,
  Compass,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  Fuel,
  Gauge,
  Globe,
  Map as MapIcon,
  ArrowUp,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Volume2,
  VolumeX,
  Zap,
  X,
} from 'lucide-react';
import {
  BIOME_PALETTES,
  CAR_FINISHES,
  CarFinish,
  inferBiomeFromCoords,
  LatLngPoint,
  WORLD_STAGES,
  WorldStage,
} from './data/worldStages';
import {
  CameraViewMode,
  DrivingCanvas,
  DrivingTelemetry,
  GameModeState,
  TouchControlState,
} from './game/DrivingCanvas';
import {
  ComputedRouteData,
  GoogleMapsRouteTracker,
} from './components/GoogleMapsRouteTracker';
import {
  PlaceSearchInput,
  SelectedPlaceResult,
} from './components/PlaceSearchInput';
import { drivingAudio } from './audio/drivingAudio';
import { SteeringWheel } from './components/SteeringWheel';
import { detectUpcomingTurn } from './utils/routeGeometry';

const HERO_IMAGE_URL = '/src/assets/images/world_grand_tour_hero_1796502728627.jpg';

const INITIAL_TELEMETRY: DrivingTelemetry = {
  speedKmh: 0,
  gear: 1,
  progress01: 0,
  lateralOffsetNormalized: 0,
  fuel: 100,
  nitro: 65,
  integrity: 100,
  score: 0,
  nearMisses: 0,
  isBoosting: false,
  steerNormalized: 0,
  impactFlash: 0,
  eventBanner: null,
};

export default function App() {
  const mapsApiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
  const hasMapsApiKey = Boolean(mapsApiKey.trim());

  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [gameState, setGameState] = useState<GameModeState>('TITLE_MENU');
  const [stageIndex, setStageIndex] = useState(0);
  const [customRoute, setCustomRoute] = useState<{
    originName: string;
    destinationName: string;
    origin: LatLngPoint;
    destination: LatLngPoint;
  } | null>(null);

  const [carFinish, setCarFinish] = useState<CarFinish>(CAR_FINISHES[0]);
  const [cameraMode, setCameraMode] = useState<CameraViewMode>('chase');
  const [muted, setMuted] = useState(false);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [runSessionKey, setRunSessionKey] = useState(1);

  const [telemetry, setTelemetry] = useState<DrivingTelemetry>(INITIAL_TELEMETRY);
  const [routeDistanceMeters, setRouteDistanceMeters] = useState(145000);
  const [routeCurvatures, setRouteCurvatures] = useState<number[]>([0, 0.15, -0.18, 0.1, 0]);
  const [routeHeadingsRad, setRouteHeadingsRad] = useState<number[]>([0]);
  const [routeNotice, setRouteNotice] = useState<string | null>(null);

  const [completedStamps, setCompletedStamps] = useState<string[]>([]);
  const [totalTourScore, setTotalTourScore] = useState(0);
  const [lastRunStats, setLastRunStats] = useState({ score: 0, nearMisses: 0 });
  const [gameOverReason, setGameOverReason] = useState<'fuel' | 'damage'>('damage');
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [webGlFailed, setWebGlFailed] = useState(false);

  // Custom route draft in expanded map drawer
  const [draftOrigin, setDraftOrigin] = useState<SelectedPlaceResult | null>(null);
  const [draftDest, setDraftDest] = useState<SelectedPlaceResult | null>(null);

  const [showWheel, setShowWheel] = useState(true);

  const touchControlsRef = useRef<TouchControlState>({
    left: false,
    right: false,
    steerAxis: null,
    throttle: false,
    brake: false,
    boost: false,
  });

  // Listen to global Google Maps Demo Quota event
  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const activeStage: WorldStage = WORLD_STAGES[stageIndex];

  const activeRoute = useMemo(() => {
    if (customRoute) {
      return {
        title: `${customRoute.originName} ke ${customRoute.destinationName}`,
        continent: 'Rute Kustom Dunia',
        originName: customRoute.originName,
        destinationName: customRoute.destinationName,
        origin: customRoute.origin,
        destination: customRoute.destination,
        fallbackWaypoints: undefined,
        biome: inferBiomeFromCoords(customRoute.origin, customRoute.destination),
        stampCode: 'CUSTOM',
      };
    }
    return {
      title: activeStage.title,
      continent: activeStage.continent,
      originName: activeStage.originName,
      destinationName: activeStage.destinationName,
      origin: activeStage.origin,
      destination: activeStage.destination,
      fallbackWaypoints: activeStage.fallbackWaypoints,
      biome: activeStage.biome,
      stampCode: activeStage.stampCode,
    };
  }, [customRoute, activeStage]);

  // Scale simulation track length cleanly so each world leg takes ~40-55 seconds of driving
  const legSimulationMeters = useMemo(() => {
    const km = Math.max(20, routeDistanceMeters / 1000);
    return Math.min(3400, Math.max(1900, 1750 + km * 3.2));
  }, [routeDistanceMeters]);

  const startStageRun = useCallback((idx?: number, clearCustom = false) => {
    drivingAudio.init();
    if (typeof idx === 'number') {
      setStageIndex(idx);
    }
    if (clearCustom) {
      setCustomRoute(null);
    }
    setRouteNotice(null);
    setTelemetry(INITIAL_TELEMETRY);
    setMapExpanded(false);
    setRunSessionKey((k) => k + 1);
    setGameState('PLAYING');
  }, []);

  const handleTogglePause = useCallback(() => {
    setGameState((prev) => {
      if (prev === 'PLAYING') return 'PAUSED';
      if (prev === 'PAUSED') return 'PLAYING';
      return prev;
    });
  }, []);

  const handleToggleMap = useCallback(() => {
    setMapExpanded((prev) => {
      const next = !prev;
      if (next && gameState === 'PLAYING') {
        setGameState('PAUSED');
      }
      return next;
    });
  }, [gameState]);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      drivingAudio.setMuted(next);
      return next;
    });
  }, []);

  // Global keyboard shortcuts (Enter/Space on Title, Esc Pause, C Camera, M Map)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (gameState === 'TITLE_MENU' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        startStageRun(stageIndex, false);
        return;
      }
      if (e.code === 'Escape') {
        if (mapExpanded) {
          setMapExpanded(false);
          return;
        }
        handleTogglePause();
      } else if (e.code === 'KeyC' && gameState === 'PLAYING') {
        setCameraMode((prev) => (prev === 'chase' ? 'hood' : 'chase'));
      } else if (e.code === 'KeyM' && (gameState === 'PLAYING' || gameState === 'PAUSED')) {
        handleToggleMap();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gameState, stageIndex, mapExpanded, startStageRun, handleTogglePause, handleToggleMap]);

  const handleRouteComputed = useCallback((data: ComputedRouteData) => {
    setRouteNotice(null);
    setRouteDistanceMeters(data.distanceMeters);
    setRouteCurvatures(data.curvatures);
    setRouteHeadingsRad(data.headingsRad);
  }, []);

  const handleRouteUnavailable = useCallback((msg: string) => {
    setRouteNotice(msg);
  }, []);

  const handleLegComplete = useCallback(
    (finalScore: number, nearMisses: number) => {
      setLastRunStats({ score: finalScore, nearMisses });
      setTotalTourScore((prev) => prev + finalScore);
      const stamp = activeRoute.stampCode;
      setCompletedStamps((prev) => (prev.includes(stamp) ? prev : [...prev, stamp]));

      if (!customRoute && stageIndex === WORLD_STAGES.length - 1) {
        setGameState('TOUR_COMPLETE');
      } else {
        setGameState('LEG_COMPLETE');
      }
    },
    [activeRoute.stampCode, customRoute, stageIndex]
  );

  const handleGameOver = useCallback((reason: 'fuel' | 'damage', finalScore: number) => {
    setGameOverReason(reason);
    setLastRunStats({ score: finalScore, nearMisses: telemetry.nearMisses });
    setGameState('GAME_OVER');
  }, [telemetry.nearMisses]);

  const handleApplyCustomRoute = () => {
    if (!draftOrigin || !draftDest) return;
    setCustomRoute({
      originName: draftOrigin.name,
      destinationName: draftDest.name,
      origin: draftOrigin.location,
      destination: draftDest.location,
    });
    startStageRun(undefined, false);
  };

  const drivenKm = ((telemetry.progress01 * routeDistanceMeters) / 1000).toFixed(1);
  const totalKm = (routeDistanceMeters / 1000).toFixed(1);
  const biomeLabel = BIOME_PALETTES[activeRoute.biome].label;

  const upcomingTurn = useMemo(
    () => detectUpcomingTurn(routeCurvatures, telemetry.progress01, legSimulationMeters),
    [routeCurvatures, telemetry.progress01, legSimulationMeters]
  );

  return (
    <APIProvider
      apiKey={mapsApiKey}
      language="id"
      region="ID"
      libraries={['places', 'routes', 'marker']}
    >
      <div className="relative w-full h-full overflow-hidden bg-[#0B0F17] text-slate-100">
        {/* Tier 2 Demo Quota Banner */}
        {quotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}

        {/* 1. Full-Viewport 3D WebGL Driving Engine (isolated from React HUD updates) */}
        <div className="absolute inset-0 z-0">
          {!webGlFailed ? (
            <DrivingCanvas
              gameState={gameState}
              biome={activeRoute.biome}
              carFinish={carFinish}
              cameraMode={cameraMode}
              routeCurvatures={routeCurvatures}
              routeHeadingsRad={routeHeadingsRad}
              legSimulationMeters={legSimulationMeters}
              runSessionKey={runSessionKey}
              touchControlsRef={touchControlsRef}
              onTelemetry={setTelemetry}
              onLegComplete={handleLegComplete}
              onGameOver={handleGameOver}
              onWebGlError={() => setWebGlFailed(true)}
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center bg-[#0B0F17] text-slate-300 p-8 text-center">
              <div>
                <h2 className="font-display text-2xl font-bold text-white mb-2">
                  Tampilan 3D Tidak Tersedia
                </h2>
                <p className="text-sm text-slate-400">
                  Perangkat Anda tidak mendukung akselerasi WebGL2 untuk simulasi 3D.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Non-blocking Impact Vignette Flash (pure opacity radial gradient, no backdrop-filter) */}
        {gameState === 'PLAYING' && telemetry.impactFlash > 0.02 && (
          <div
            aria-hidden="true"
            className="absolute inset-0 z-10 pointer-events-none transition-opacity duration-75"
            style={{
              opacity: Math.min(0.75, telemetry.impactFlash * 0.75),
              background:
                'radial-gradient(circle at center, rgba(220,38,38,0) 52%, rgba(220,38,38,0.48) 100%)',
            }}
          />
        )}

        {/* 2. TITLE SCREEN OVERLAY */}
        {gameState === 'TITLE_MENU' && (
          <div className="absolute inset-0 z-20 flex flex-col justify-between">
            {/* Key-Art Hero Backdrop with measured scrim */}
            {!heroImgFailed && (
              <img
                src={HERO_IMAGE_URL}
                alt="Mobil grand tourer di jalan raya pesisir dunia"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="absolute inset-0 w-full h-full object-cover opacity-85 pointer-events-none"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-r from-[#0B0F17]/95 via-[#0B0F17]/72 to-[#0B0F17]/25 pointer-events-none" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0B0F17] via-transparent to-[#0B0F17]/40 pointer-events-none" />

            {/* Top Minimal Header Lockup */}
            <div className="relative z-10 px-6 md:px-12 pt-6 md:pt-8 flex items-center justify-between">
              <div className="flex items-center gap-3 text-xs text-slate-300 tracking-wide">
                <Globe className="w-4 h-4 text-amber-400" />
                <span>Tur Dunia 5 Benua</span>
                <span aria-hidden="true">·</span>
                <span>Rute Nyata Google Maps</span>
                {completedStamps.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-num text-amber-400">
                      {completedStamps.length}/5 Stempel Paspor
                    </span>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={handleToggleMute}
                className="px-3 py-2 rounded-lg bg-[#141B26]/90 border border-white/10 text-xs font-medium text-slate-200 hover:bg-[#1E293B] transition-colors flex items-center gap-2 whitespace-nowrap shrink-0"
              >
                {muted ? <VolumeX className="w-4 h-4 text-slate-400" /> : <Volume2 className="w-4 h-4 text-amber-400" />}
                <span>{muted ? 'Suara Mati' : 'Suara Aktif'}</span>
              </button>
            </div>

            {/* Main Left Editorial Title Lockup & Setup */}
            <div className="relative z-10 px-6 md:px-12 my-auto max-w-2xl">
              {/* Bespoke Inline SVG Title Lockup */}
              <svg
                viewBox="0 0 560 92"
                className="w-full max-w-lg h-auto mb-3"
                role="img"
                aria-label="Grand Tour Dunia"
              >
                <path
                  d="M4 18 L48 18 L58 6 L160 6"
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth="2.5"
                />
                <text
                  x="4"
                  y="56"
                  fill="#F8FAFC"
                  fontFamily="Oxanium, sans-serif"
                  fontWeight="800"
                  fontSize="46"
                  letterSpacing="2"
                >
                  GRAND TOUR DUNIA
                </text>
                <text
                  x="6"
                  y="82"
                  fill="#CBD5E1"
                  fontFamily="Plus Jakarta Sans, sans-serif"
                  fontWeight="500"
                  fontSize="15"
                  letterSpacing="0.5"
                >
                  Ekspedisi Mengemudi Lintas Benua · 3D &amp; Peta Langsung
                </text>
              </svg>

              {/* Stage Selector */}
              <div className="mt-5 mb-5">
                <div className="text-xs font-medium text-slate-400 mb-2">
                  Pilih Etape Perjalanan
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {WORLD_STAGES.map((st, idx) => {
                    const isSelected = !customRoute && idx === stageIndex;
                    const hasStamp = completedStamps.includes(st.stampCode);
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => {
                          setCustomRoute(null);
                          setStageIndex(idx);
                        }}
                        className={`text-left px-3.5 py-2.5 rounded-lg border transition-colors ${
                          isSelected
                            ? 'bg-amber-500/15 border-amber-400 text-white'
                            : 'bg-[#141B26]/90 border-white/10 text-slate-300 hover:border-white/25'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span>
                            Etape {st.legNumber} · {st.continent}
                          </span>
                          {hasStamp && <Check className="w-3.5 h-3.5 text-emerald-400" />}
                        </div>
                        <div className="text-sm font-semibold truncate mt-0.5">
                          {st.originName} → {st.destinationName}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Car Paint Selector */}
              <div className="mb-6 flex flex-wrap items-center gap-3">
                <span className="text-xs font-medium text-slate-400">Warna Mobil:</span>
                <div className="flex items-center gap-2">
                  {CAR_FINISHES.map((fin) => {
                    const active = fin.id === carFinish.id;
                    return (
                      <button
                        key={fin.id}
                        type="button"
                        onClick={() => setCarFinish(fin)}
                        title={fin.name}
                        aria-label={`Pilih warna ${fin.name}`}
                        className={`w-7 h-7 rounded-full border-2 transition-transform ${
                          active ? 'border-white scale-110' : 'border-white/25 hover:scale-105'
                        }`}
                        style={{ backgroundColor: fin.hex }}
                      />
                    );
                  })}
                </div>
                <span className="text-xs text-slate-300">{carFinish.name}</span>
              </div>

              {/* Primary CTA */}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => startStageRun(stageIndex, false)}
                  className="px-7 py-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-base tracking-wide transition-colors flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-5 h-5 fill-current" />
                  <span>Mulai Mengemudi</span>
                </button>

                <button
                  type="button"
                  onClick={() => setMapExpanded(true)}
                  className="px-4 py-3.5 rounded-lg bg-[#141B26]/90 hover:bg-[#1E293B] border border-white/15 text-slate-200 text-sm font-medium transition-colors flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Compass className="w-4 h-4 text-amber-400" />
                  <span>Cari Rute Bebas</span>
                </button>
              </div>
            </div>

            {/* Single Flat Control Hint Line */}
            <div className="relative z-10 px-6 md:px-12 pb-5 text-xs text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>W/S Gas &amp; Rem</span>
              <span aria-hidden="true">·</span>
              <span>A/D Kemudi</span>
              <span aria-hidden="true">·</span>
              <span>Shift/Spasi Turbo</span>
              <span aria-hidden="true">·</span>
              <span>C Ganti Kamera</span>
              <span aria-hidden="true">·</span>
              <span>M Peta Dunia</span>
              <span aria-hidden="true">·</span>
              <span>Esc Jeda</span>
            </div>
          </div>
        )}

        {/* 3. ACTIVE GAMEPLAY HUD (pointer-events: none wrapper, >=85% unobstructed) */}
        {gameState !== 'TITLE_MENU' && (
          <div className="absolute inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 md:p-6">
            {/* Top Row: Route Progress (Left) + Google Maps Mini-Map (Right) */}
            <div className="flex items-start justify-between gap-4">
              {/* Top-Left Route Telemetry */}
              <div className="pointer-events-auto bg-[#0B0F17]/88 border border-white/12 rounded-xl px-4 py-3 max-w-xs sm:max-w-sm">
                <div className="text-[11px] text-slate-400 flex items-center gap-1.5 truncate">
                  <span>{activeRoute.continent}</span>
                  <span aria-hidden="true">·</span>
                  <span>{biomeLabel}</span>
                </div>
                <div className="font-display text-sm md:text-base font-bold text-white truncate mt-0.5">
                  {activeRoute.originName} → {activeRoute.destinationName}
                </div>

                <div className="mt-2.5 flex items-center justify-between text-xs font-mono-num text-slate-300">
                  <span>
                    {drivenKm} / {totalKm} km
                  </span>
                  <span className="text-amber-400 font-semibold">
                    {Math.round(telemetry.progress01 * 100)}%
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden mt-1.5">
                  <div
                    className="h-full bg-amber-400 transition-transform duration-150 origin-left"
                    style={{ transform: `scaleX(${Math.max(0.02, telemetry.progress01)})` }}
                  />
                </div>

                {routeNotice && (
                  <p className="mt-2 text-[11px] text-amber-300 leading-snug">{routeNotice}</p>
                )}
              </div>

              {/* Top-Right Compact Heading-Up Mini-Map + Turn Callout */}
              <div className="pointer-events-auto flex flex-col items-end gap-1.5">
                <div className="w-40 h-28 sm:w-56 sm:h-40 rounded-xl overflow-hidden border border-white/15 bg-[#141B26] shadow-lg relative">
                  <GoogleMapsRouteTracker
                    origin={activeRoute.origin}
                    destination={activeRoute.destination}
                    originName={activeRoute.originName}
                    destinationName={activeRoute.destinationName}
                    fallbackWaypoints={activeRoute.fallbackWaypoints}
                    progress01={telemetry.progress01}
                    lateralOffsetNormalized={telemetry.lateralOffsetNormalized}
                    expanded={false}
                    quotaExceeded={quotaExceeded}
                    hasMapsApiKey={hasMapsApiKey}
                    onRouteComputed={handleRouteComputed}
                    onRouteUnavailable={handleRouteUnavailable}
                  />
                  <button
                    type="button"
                    onClick={handleToggleMap}
                    className="absolute bottom-2 right-2 px-2.5 py-1 rounded bg-[#0B0F17]/90 border border-white/15 text-[11px] font-medium text-slate-200 hover:bg-[#1E293B] flex items-center gap-1 cursor-pointer"
                  >
                    <MapIcon className="w-3 h-3 text-amber-400" />
                    <span>Peta (M)</span>
                  </button>
                </div>

                {/* Live Turn-by-Turn Indicator Synchronized with Mini-Map & 3D Road */}
                <div
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-2 shadow-md transition-colors ${
                    upcomingTurn.direction === 'straight'
                      ? 'bg-[#0B0F17]/85 border-white/12 text-slate-300'
                      : upcomingTurn.severity === 'sharp'
                        ? 'bg-rose-950/90 border-rose-400/50 text-rose-200'
                        : 'bg-[#0B0F17]/90 border-amber-400/45 text-amber-200'
                  }`}
                >
                  {upcomingTurn.direction === 'left' ? (
                    <CornerUpLeft className="w-4 h-4 text-amber-400 shrink-0" />
                  ) : upcomingTurn.direction === 'right' ? (
                    <CornerUpRight className="w-4 h-4 text-amber-400 shrink-0" />
                  ) : (
                    <ArrowUp className="w-4 h-4 text-emerald-400 shrink-0" />
                  )}
                  <span className="whitespace-nowrap">
                    {upcomingTurn.direction === 'straight'
                      ? 'Jalur Lurus'
                      : `${
                          upcomingTurn.severity === 'sharp'
                            ? 'Tikungan Tajam'
                            : upcomingTurn.severity === 'medium'
                              ? 'Tikungan'
                              : 'Belok Halus'
                        } ${upcomingTurn.direction === 'left' ? 'Kiri' : 'Kanan'}`}
                  </span>
                </div>
              </div>
            </div>

            {/* Center Ephemeral Event Callout */}
            {telemetry.eventBanner && (
              <div className="self-center px-4 py-1.5 rounded-lg bg-[#0B0F17]/90 border border-amber-500/40 text-xs md:text-sm font-medium text-amber-300">
                {telemetry.eventBanner}
              </div>
            )}

            {/* Bottom Cluster: Ergonomic Steering Wheel + Speedometer Dock + Pedals */}
            <div className="flex items-end justify-between gap-3">
              {/* Ergonomic GT Steering Wheel (bottom-left) */}
              {showWheel ? (
                <div className="pointer-events-auto shrink-0">
                  <SteeringWheel
                    externalSteer={telemetry.steerNormalized}
                    onSteerChange={(axis) => {
                      touchControlsRef.current.steerAxis = axis;
                    }}
                  />
                </div>
              ) : (
                <div className="hidden md:block w-12" />
              )}

              {/* Center Automotive HUD Dock */}
              <div className="pointer-events-auto mx-auto bg-[#0B0F17]/90 border border-white/12 rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-4 md:gap-5">
                {/* Speed & Gear */}
                <div className="flex items-baseline gap-2.5">
                  <Gauge className="w-4 h-4 text-amber-400 self-center hidden sm:block" />
                  <span className="font-display font-extrabold text-2xl md:text-3xl text-white font-mono-num leading-none">
                    {telemetry.speedKmh}
                  </span>
                  <div className="text-[11px] leading-tight text-slate-400">
                    <div>KM/J</div>
                    <div className="font-mono-num text-amber-400 font-bold">
                      G{telemetry.gear}
                    </div>
                  </div>
                </div>

                <div className="h-7 w-px bg-white/10 hidden sm:block" />

                {/* Fuel, Nitro, Integrity Gauges */}
                <div className="flex items-center gap-3 md:gap-4 text-xs">
                  <div className="w-16 sm:w-20">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                      <span className="flex items-center gap-1">
                        <Fuel className="w-3 h-3 text-emerald-400" /> Bensin
                      </span>
                      <span className="font-mono-num text-slate-200">{telemetry.fuel}%</span>
                    </div>
                    <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${
                          telemetry.fuel < 25 ? 'bg-rose-500' : 'bg-emerald-400'
                        }`}
                        style={{ width: `${telemetry.fuel}%` }}
                      />
                    </div>
                  </div>

                  <div className="w-16 sm:w-20">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                      <span className="flex items-center gap-1">
                        <Zap className="w-3 h-3 text-sky-400" /> Nitro
                      </span>
                      <span className="font-mono-num text-slate-200">{telemetry.nitro}%</span>
                    </div>
                    <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-sky-400"
                        style={{ width: `${telemetry.nitro}%` }}
                      />
                    </div>
                  </div>

                  <div className="w-16 sm:w-20 hidden sm:block">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
                      <span className="flex items-center gap-1">
                        <Shield className="w-3 h-3 text-amber-400" /> Kondisi
                      </span>
                      <span className="font-mono-num text-slate-200">{telemetry.integrity}%</span>
                    </div>
                    <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${
                          telemetry.integrity < 35 ? 'bg-rose-500' : 'bg-amber-400'
                        }`}
                        style={{ width: `${telemetry.integrity}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="h-7 w-px bg-white/10 hidden md:block" />

                {/* Score */}
                <div className="hidden md:block text-right">
                  <div className="text-[10px] text-slate-400">SKOR</div>
                  <div className="font-mono-num text-sm font-bold text-white">
                    {telemetry.score.toLocaleString('id-ID')}
                  </div>
                </div>

                {/* Quick Actions */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setShowWheel((v) => !v)}
                    title={showWheel ? 'Sembunyikan Setir' : 'Tampilkan Setir'}
                    aria-label={showWheel ? 'Sembunyikan Setir' : 'Tampilkan Setir'}
                    className={`px-2.5 py-2 rounded-lg border text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      showWheel
                        ? 'bg-amber-500/20 border-amber-400/50 text-amber-300'
                        : 'bg-[#141B26] hover:bg-[#1E293B] border-white/10 text-slate-300'
                    }`}
                  >
                    Setir
                  </button>
                  <button
                    type="button"
                    onClick={() => setCameraMode((m) => (m === 'chase' ? 'hood' : 'chase'))}
                    title="Ganti Kamera (C)"
                    aria-label="Ganti kamera"
                    className="p-2 rounded-lg bg-[#141B26] hover:bg-[#1E293B] border border-white/10 text-slate-200 cursor-pointer"
                  >
                    <Camera className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleToggleMute}
                    title="Suara"
                    aria-label="Suara"
                    className="p-2 rounded-lg bg-[#141B26] hover:bg-[#1E293B] border border-white/10 text-slate-200 cursor-pointer"
                  >
                    {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={handleTogglePause}
                    title="Jeda (Esc)"
                    aria-label="Jeda permainan"
                    className="p-2 rounded-lg bg-[#141B26] hover:bg-[#1E293B] border border-white/10 text-slate-200 cursor-pointer"
                  >
                    <Pause className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Ergonomic Pedals (Brake / Nitro / Gas) */}
              {showWheel ? (
                <div className="pointer-events-auto flex items-end gap-2 shrink-0">
                  <button
                    type="button"
                    onPointerDown={() => (touchControlsRef.current.brake = true)}
                    onPointerUp={() => (touchControlsRef.current.brake = false)}
                    onPointerLeave={() => (touchControlsRef.current.brake = false)}
                    onPointerCancel={() => (touchControlsRef.current.brake = false)}
                    className="w-12 h-16 sm:w-14 sm:h-18 rounded-xl bg-[#141B26]/90 hover:bg-rose-950/90 active:bg-rose-600 active:text-white border border-rose-500/35 text-xs font-display font-bold text-rose-200 cursor-pointer transition-colors touch-none"
                  >
                    REM
                  </button>
                  <button
                    type="button"
                    onPointerDown={() => {
                      touchControlsRef.current.throttle = true;
                      touchControlsRef.current.boost = true;
                    }}
                    onPointerUp={() => {
                      touchControlsRef.current.throttle = false;
                      touchControlsRef.current.boost = false;
                    }}
                    onPointerLeave={() => {
                      touchControlsRef.current.throttle = false;
                      touchControlsRef.current.boost = false;
                    }}
                    onPointerCancel={() => {
                      touchControlsRef.current.throttle = false;
                      touchControlsRef.current.boost = false;
                    }}
                    className="w-12 h-20 sm:w-14 sm:h-22 rounded-xl bg-[#141B26]/90 hover:bg-sky-950/90 active:bg-sky-500 active:text-slate-950 border border-sky-400/35 text-xs font-display font-bold text-sky-200 cursor-pointer transition-colors touch-none"
                  >
                    NITRO
                  </button>
                  <button
                    type="button"
                    onPointerDown={() => (touchControlsRef.current.throttle = true)}
                    onPointerUp={() => (touchControlsRef.current.throttle = false)}
                    onPointerLeave={() => (touchControlsRef.current.throttle = false)}
                    onPointerCancel={() => (touchControlsRef.current.throttle = false)}
                    className="w-14 h-24 sm:w-16 sm:h-28 rounded-xl bg-amber-500 hover:bg-amber-400 active:bg-amber-300 text-slate-950 font-display font-extrabold text-sm cursor-pointer transition-colors shadow-lg touch-none"
                  >
                    GAS
                  </button>
                </div>
              ) : (
                <div className="hidden md:block w-12" />
              )}
            </div>
          </div>
        )}

        {/* 4. EXPANDED GOOGLE MAPS WORLD ROUTE PLANNER MODAL */}
        {mapExpanded && (
          <div className="absolute inset-0 z-30 bg-[#0B0F17]/90 flex items-center justify-center p-4 md:p-8">
            <div className="w-full max-w-5xl h-[85vh] bg-[#141B26] border border-white/15 rounded-2xl overflow-hidden flex flex-col md:flex-row shadow-2xl">
              {/* Left Sidebar: Route Search & Presets */}
              <div className="w-full md:w-88 shrink-0 p-5 border-b md:border-b-0 md:border-r border-white/10 flex flex-col justify-between overflow-y-auto tour-scroll">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-lg font-bold text-white">
                      Navigasi Rute Dunia
                    </h2>
                    <button
                      type="button"
                      onClick={() => setMapExpanded(false)}
                      className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer"
                      aria-label="Tutup peta"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>

                  <p className="text-xs text-slate-400 leading-relaxed">
                    Cari kota asal dan tujuan darat di seluruh dunia menggunakan Google Maps, atau pilih etape tur dunia.
                  </p>

                  <div className="space-y-3 pt-1">
                    <PlaceSearchInput
                      label="Kota Asal"
                      placeholder="Contoh: Surabaya, London, Seoul..."
                      selectedName={draftOrigin?.name ?? activeRoute.originName}
                      onSelect={setDraftOrigin}
                    />
                    <PlaceSearchInput
                      label="Kota Tujuan"
                      placeholder="Contoh: Malang, Milan, Osaka..."
                      selectedName={draftDest?.name ?? activeRoute.destinationName}
                      onSelect={setDraftDest}
                    />

                    <button
                      type="button"
                      disabled={!draftOrigin || !draftDest}
                      onClick={handleApplyCustomRoute}
                      className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 font-semibold text-sm transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Berkendara di Rute Ini
                    </button>
                  </div>

                  <div className="pt-3 border-t border-white/10">
                    <div className="text-xs font-medium text-slate-400 mb-2">
                      Atau Lompat ke Etape Dunia
                    </div>
                    <div className="space-y-1.5">
                      {WORLD_STAGES.map((st, idx) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => startStageRun(idx, true)}
                          className="w-full text-left px-3 py-2 rounded-lg bg-[#0B0F17] hover:bg-white/10 border border-white/10 text-xs transition-colors flex items-center justify-between cursor-pointer"
                        >
                          <span className="text-slate-200 font-medium truncate">
                            {st.legNumber}. {st.originName} → {st.destinationName}
                          </span>
                          <span className="text-slate-400 shrink-0 ml-2">{st.continent}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {gameState === 'PAUSED' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMapExpanded(false);
                      setGameState('PLAYING');
                    }}
                    className="mt-4 w-full py-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-sm font-medium cursor-pointer"
                  >
                    Lanjutkan Mengemudi
                  </button>
                )}
              </div>

              {/* Right Map Canvas */}
              <div className="flex-1 min-h-[280px] relative">
                <GoogleMapsRouteTracker
                  origin={draftOrigin?.location ?? activeRoute.origin}
                  destination={draftDest?.location ?? activeRoute.destination}
                  originName={draftOrigin?.name ?? activeRoute.originName}
                  destinationName={draftDest?.name ?? activeRoute.destinationName}
                  fallbackWaypoints={
                    draftOrigin || draftDest ? undefined : activeRoute.fallbackWaypoints
                  }
                  progress01={telemetry.progress01}
                  lateralOffsetNormalized={telemetry.lateralOffsetNormalized}
                  expanded={true}
                  quotaExceeded={quotaExceeded}
                  hasMapsApiKey={hasMapsApiKey}
                  onRouteComputed={handleRouteComputed}
                  onRouteUnavailable={handleRouteUnavailable}
                />
              </div>
            </div>
          </div>
        )}

        {/* 5. PAUSE MODAL */}
        {gameState === 'PAUSED' && !mapExpanded && (
          <div className="absolute inset-0 z-30 bg-[#0B0F17]/82 flex items-center justify-center p-4">
            <div className="w-full max-w-sm bg-[#141B26] border border-white/15 rounded-2xl p-6 text-center shadow-2xl">
              <h2 className="font-display text-2xl font-bold text-white">Permainan Dijeda</h2>
              <p className="text-sm text-slate-400 mt-1">
                {activeRoute.originName} → {activeRoute.destinationName}
              </p>

              <div className="mt-6 flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => setGameState('PLAYING')}
                  className="w-full py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer"
                >
                  Lanjut Mengemudi
                </button>
                <button
                  type="button"
                  onClick={() => startStageRun(undefined, false)}
                  className="w-full py-3 rounded-lg bg-white/10 hover:bg-white/15 text-white font-medium text-sm cursor-pointer"
                >
                  Ulangi Etape
                </button>
                <button
                  type="button"
                  onClick={() => setGameState('TITLE_MENU')}
                  className="w-full py-3 rounded-lg border border-white/15 hover:bg-white/5 text-slate-300 text-sm cursor-pointer"
                >
                  Menu Utama
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 6. LEG COMPLETE / WORLD TOUR VICTORY MODAL */}
        {(gameState === 'LEG_COMPLETE' || gameState === 'TOUR_COMPLETE') && (
          <div className="absolute inset-0 z-30 bg-[#0B0F17]/85 flex items-center justify-center p-4">
            <div className="w-full max-w-md bg-[#141B26] border border-white/15 rounded-2xl p-6 md:p-7 shadow-2xl">
              <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold mb-2">
                <Flag className="w-4 h-4" />
                <span>
                  {gameState === 'TOUR_COMPLETE'
                    ? 'EKSPEDISI KELILING DUNIA SELESAI'
                    : 'ETAPE BERHASIL DISELESAIKAN'}
                </span>
              </div>

              <h2 className="font-display text-2xl font-bold text-white">
                {gameState === 'TOUR_COMPLETE'
                  ? 'Selamat! Anda Mengelilingi Dunia'
                  : `Tiba di ${activeRoute.destinationName}`}
              </h2>
              <p className="text-sm text-slate-400 mt-1">
                Stempel paspor {activeRoute.stampCode} berhasil dicatat.
              </p>

              <div className="grid grid-cols-3 gap-3 my-5 p-3.5 rounded-xl bg-[#0B0F17] border border-white/10 text-center">
                <div>
                  <div className="text-[11px] text-slate-400">Jarak Nyata</div>
                  <div className="font-mono-num text-sm font-bold text-white mt-0.5">
                    {totalKm} km
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Salip Tipis</div>
                  <div className="font-mono-num text-sm font-bold text-sky-400 mt-0.5">
                    {lastRunStats.nearMisses}x
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-400">Skor Etape</div>
                  <div className="font-mono-num text-sm font-bold text-amber-400 mt-0.5">
                    {lastRunStats.score.toLocaleString('id-ID')}
                  </div>
                </div>
              </div>

              {gameState === 'TOUR_COMPLETE' && (
                <div className="mb-5 text-xs text-slate-300 text-center">
                  Total Skor Tur Dunia:{' '}
                  <span className="font-mono-num font-bold text-amber-400">
                    {totalTourScore.toLocaleString('id-ID')}
                  </span>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2.5">
                {gameState === 'LEG_COMPLETE' && !customRoute && stageIndex < WORLD_STAGES.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => startStageRun(stageIndex + 1, true)}
                    className="flex-1 py-3 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer whitespace-nowrap"
                  >
                    Lanjut ke {WORLD_STAGES[stageIndex + 1].originName}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => startStageRun(0, true)}
                    className="flex-1 py-3 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm cursor-pointer whitespace-nowrap"
                  >
                    Mulai Tur Baru
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setGameState('TITLE_MENU')}
                  className="py-3 px-4 rounded-lg border border-white/15 hover:bg-white/5 text-slate-200 text-sm font-medium cursor-pointer whitespace-nowrap"
                >
                  Menu Utama
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 7. GAME OVER MODAL */}
        {gameState === 'GAME_OVER' && (
          <div className="absolute inset-0 z-30 bg-[#0B0F17]/85 flex items-center justify-center p-4">
            <div className="w-full max-w-sm bg-[#141B26] border border-white/15 rounded-2xl p-6 text-center shadow-2xl">
              <h2 className="font-display text-2xl font-bold text-rose-400">
                {gameOverReason === 'fuel' ? 'Kehabisan Bensin' : 'Mobil Rusak Parah'}
              </h2>
              <p className="text-sm text-slate-300 mt-1.5">
                {gameOverReason === 'fuel'
                  ? 'Ambil orb hijau di jalan untuk mengisi bensin selama perjalanan.'
                  : 'Hindari tabrakan dengan lalu lintas agar kondisi mobil tetap aman.'}
              </p>

              <div className="my-5 p-3 rounded-xl bg-[#0B0F17] border border-white/10">
                <div className="text-xs text-slate-400">Skor Tercapai</div>
                <div className="font-mono-num text-xl font-bold text-amber-400 mt-0.5">
                  {lastRunStats.score.toLocaleString('id-ID')}
                </div>
              </div>

              <div className="flex flex-col gap-2.5">
                <button
                  type="button"
                  onClick={() => startStageRun(undefined, false)}
                  className="w-full py-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Main Lagi</span>
                </button>
                <button
                  type="button"
                  onClick={() => setGameState('TITLE_MENU')}
                  className="w-full py-3 rounded-lg border border-white/15 hover:bg-white/5 text-slate-300 text-sm cursor-pointer"
                >
                  Menu Utama
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </APIProvider>
  );
}
