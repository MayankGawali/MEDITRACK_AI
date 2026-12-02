"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Camera,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Info,
  Layers,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Save,
  Sliders,
  Square,
  X,
} from "lucide-react";
import { fetchPassportList } from "@/lib/api";
import type { PassportSummaryItem, ReportDetail } from "@/lib/types";
import {
  ALL_LAYERS_FALSE,
  ALL_LAYERS_TRUE,
  BIOLOGICAL_COMPONENTS,
  CLOT_STAGES,
  DEFAULT_VISUAL_SETTINGS,
  LAYER_GROUPS,
  VISUALIZATION_MODES,
  computeReportSimulationProfile,
  type BloodLayerKey,
  type CameraPresetId,
  type LayerSelectionMap,
  type QualityPresetId,
  type StudioVisualSettings,
  type VisualizationModeId,
} from "./bio3d/bloodKnowledge";
import { BloodSceneCanvas } from "./bio3d/BloodSceneCanvas";
import { YourBloodProfilePanel } from "./bio3d/YourBloodProfilePanel";
import { StatusBadge, formatNumericValue, formatReferenceRange } from "./ui/DesignSystem";

const SAVED_VIEW_STORAGE_KEY = "meditrack_3d_custom_view_v1";

export function BiologicalStudio3D({
  activeReport,
  onNavigate,
}: {
  activeReport: ReportDetail | null;
  onNavigate: (tab: string) => void;
}) {
  const reportProfile = useMemo(
    () => computeReportSimulationProfile(activeReport),
    [activeReport]
  );

  const [mode, setMode] = useState<VisualizationModeId>(() => reportProfile.mode);
  const [layers, setLayers] = useState<LayerSelectionMap>(() => ({ ...reportProfile.layers }));
  const [settings, setSettings] = useState<StudioVisualSettings>(() => ({
    ...reportProfile.settings,
  }));
  const [paused, setPaused] = useState(false);
  const [clotStage, setClotStage] = useState<number>(1);
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>("overview");
  const [cameraResetNonce, setCameraResetNonce] = useState(0);
  const [selectedLayer, setSelectedLayer] = useState<BloodLayerKey | null>(
    () => reportProfile.focusLayer
  );
  const [showSettings, setShowSettings] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [hideControls, setHideControls] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [passportItems, setPassportItems] = useState<PassportSummaryItem[]>([]);

  const viewportStageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    fetchPassportList().then(setPassportItems).catch(() => {});
  }, [activeReport?.report_id]);

  useEffect(() => {
    function handleFsChange() {
      const fsEl = document.fullscreenElement;
      if (!fsEl) {
        setIsFullscreen(false);
        setHideControls(false);
      }
    }
    document.addEventListener("fullscreenchange", handleFsChange);
    return () => document.removeEventListener("fullscreenchange", handleFsChange);
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !document.fullscreenElement) {
        setIsFullscreen(false);
        setHideControls(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isFullscreen]);

  const activeLayerCount = useMemo(
    () => Object.values(layers).filter(Boolean).length,
    [layers]
  );

  function applyMode(nextMode: VisualizationModeId) {
    setMode(nextMode);
    if (nextMode !== "custom") {
      setLayers({ ...VISUALIZATION_MODES[nextMode].layers });
    }
    if (nextMode === "clotting") setClotStage(1);
  }

  function syncSimulationToReport() {
    setMode(reportProfile.mode);
    setLayers({ ...reportProfile.layers });
    setSettings({ ...reportProfile.settings });
    setSelectedLayer(reportProfile.focusLayer);
    setSavedNotice("Simulation synced to active laboratory report.");
    setTimeout(() => setSavedNotice(null), 2500);
  }

  function toggleLayer(key: BloodLayerKey) {
    setMode("custom");
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  async function toggleFullscreen() {
    if (isFullscreen) {
      setIsFullscreen(false);
      setHideControls(false);
      if (document.fullscreenElement) {
        await document.exitFullscreen().catch(() => {});
      }
      return;
    }

    setIsFullscreen(true);
    setHideControls(false);
    const el = viewportStageRef.current;
    if (el && el.requestFullscreen) {
      await el.requestFullscreen().catch(() => {
        // Fallback to CSS fixed-inset fullscreen if native fullscreen is blocked
      });
    }
  }

  function handleSaveCustomView() {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(
      SAVED_VIEW_STORAGE_KEY,
      JSON.stringify({ layers, settings, mode })
    );
    setSavedNotice("Custom view saved locally.");
    setTimeout(() => setSavedNotice(null), 2500);
  }

  function handleRestoreCustomView() {
    if (typeof window === "undefined") return;
    const raw = window.localStorage.getItem(SAVED_VIEW_STORAGE_KEY);
    if (!raw) {
      setSavedNotice("No saved custom view found yet.");
      setTimeout(() => setSavedNotice(null), 2500);
      return;
    }
    try {
      const parsed = JSON.parse(raw) as {
        layers?: LayerSelectionMap;
        settings?: StudioVisualSettings;
        mode?: VisualizationModeId;
      };
      if (parsed.layers) setLayers(parsed.layers);
      if (parsed.settings) setSettings(parsed.settings);
      setMode(parsed.mode ?? "custom");
      setSavedNotice("Saved view restored.");
      setTimeout(() => setSavedNotice(null), 2500);
    } catch {
      setSavedNotice("Saved view could not be parsed.");
    }
  }

  const readingByKey = useMemo(
    () => new Map((activeReport?.readings ?? []).map((r) => [r.canonical_name, r])),
    [activeReport]
  );

  const inspectedInfo = selectedLayer ? BIOLOGICAL_COMPONENTS[selectedLayer] : null;
  const inspectedReadings = useMemo(() => {
    if (!inspectedInfo) return [];
    return inspectedInfo.relatedCanonicals
      .map((c) => readingByKey.get(c))
      .filter((r): r is NonNullable<typeof r> => Boolean(r));
  }, [inspectedInfo, readingByKey]);

  const settingsDrawerContent = (
    <aside
      role="dialog"
      aria-label="Visual Simulation Settings"
      className={`${
        isFullscreen ? "absolute inset-y-0 right-0 z-40" : "fixed inset-y-0 right-0 z-50"
      } flex w-80 max-w-[90vw] flex-col border-l border-[#D8D4C5] bg-[#F8F7F0]/95 shadow-2xl backdrop-blur-md`}
    >
      <div className="flex items-center justify-between border-b border-[#D8D4C5] bg-[#F3F0E5] px-5 py-4">
        <div>
          <h3 className="font-editorial text-base font-bold text-[#244B43]">
            Visual Simulation Settings
          </h3>
          <p className="text-[11px] text-[#4A5D58]">
            Live 3D appearance controls — never alters clinical math
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowSettings(false)}
          aria-label="Close visual settings"
          className="rounded-lg p-1.5 text-[#4A5D58] hover:bg-white/70 hover:text-[#244B43]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-[#244B43]">Scene Parameters</span>
          <button
            type="button"
            onClick={() => setSettings({ ...DEFAULT_VISUAL_SETTINGS })}
            className="text-[11px] font-semibold text-[#397F79] hover:underline"
          >
            Reset Defaults
          </button>
        </div>

        {(
          [
            { key: "cellDensity", label: "Cell Density", min: 0.4, max: 1.4, step: 0.1 },
            { key: "animationSpeed", label: "Flow Speed", min: 0.2, max: 2.0, step: 0.1 },
            { key: "particleDensity", label: "Molecular Density", min: 0.3, max: 1.5, step: 0.1 },
            { key: "scale", label: "Cell Scale", min: 0.7, max: 1.3, step: 0.05 },
            { key: "lightingIntensity", label: "Lighting & Specular", min: 0.5, max: 1.8, step: 0.1 },
            { key: "backgroundIntensity", label: "Background Brightness", min: 0.4, max: 1.6, step: 0.1 },
            { key: "cameraSensitivity", label: "Camera Sensitivity", min: 0.4, max: 1.8, step: 0.1 },
          ] as const
        ).map((ctrl) => (
          <label key={ctrl.key} className="block rounded-xl border border-[#E4E0D3] bg-white p-3">
            <div className="flex justify-between font-medium text-[#1A2E29]">
              <span>{ctrl.label}</span>
              <span className="font-mono font-semibold text-[#244B43]">
                {settings[ctrl.key]}x
              </span>
            </div>
            <input
              type="range"
              min={ctrl.min}
              max={ctrl.max}
              step={ctrl.step}
              value={settings[ctrl.key]}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  [ctrl.key]: Number(e.target.value),
                }))
              }
              className="mt-2 w-full accent-[#244B43]"
            />
          </label>
        ))}

        <div className="space-y-3 rounded-xl border border-[#E4E0D3] bg-white p-3">
          <label className="block font-medium text-[#1A2E29]">
            Quality Preset
            <select
              value={settings.quality}
              onChange={(e) =>
                setSettings((prev) => ({
                  ...prev,
                  quality: e.target.value as QualityPresetId,
                }))
              }
              className="mt-1.5 w-full rounded-lg border border-[#D8D4C5] bg-[#FAF9F4] px-2.5 py-1.5 text-xs text-[#1A2E29]"
            >
              <option value="auto">Automatic</option>
              <option value="low">Low</option>
              <option value="balanced">Balanced</option>
              <option value="high">High</option>
            </select>
          </label>

          <label className="flex cursor-pointer items-center gap-2 text-[#1A2E29]">
            <input
              type="checkbox"
              checked={settings.showLabels}
              onChange={(e) =>
                setSettings((prev) => ({ ...prev, showLabels: e.target.checked }))
              }
              className="accent-[#244B43]"
            />
            <span>Show Floating Legend Chips</span>
          </label>
        </div>

        {activeReport && (
          <button
            type="button"
            onClick={syncSimulationToReport}
            className="w-full rounded-xl border border-[#2B3F39]/25 bg-[#E2EEE6] px-3 py-2.5 text-xs font-semibold text-[#244B43] hover:bg-[#D2E5D9]"
          >
            Re-Sync Appearance to Active Report
          </button>
        )}
      </div>
    </aside>
  );

  return (
    <div className="space-y-6">
      {/* Studio Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#D8D4C5] pb-5">
        <div>
          <h1 className="font-editorial text-3xl font-bold text-[#244B43]">
            3D Biological Studio
          </h1>
          <p className="mt-1 max-w-2xl text-xs text-[#4A5D58]">
            Interactive multi-layer blood composition explorer adapting visually to
            your active report. This 3D scene is an educational biological
            simulation and does not represent a direct microscopic scan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Visualization mode"
            value={mode}
            onChange={(e) => applyMode(e.target.value as VisualizationModeId)}
            className="rounded-full border border-[#D8D4C5] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#244B43]"
          >
            {Object.values(VISUALIZATION_MODES).map((m) => (
              <option key={m.id} value={m.id}>
                Mode: {m.label}
              </option>
            ))}
          </select>

          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#2B3F39]/25 bg-[#DCEDEA] px-3 py-1.5 text-xs font-semibold text-[#244B43]">
            <Layers className="h-3.5 w-3.5" />
            <span>{activeLayerCount} Active</span>
          </span>

          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#244B43] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3832]"
          >
            {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            <span>{paused ? "Play" : "Pause"}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSettings((s) => !s)}
            aria-expanded={showSettings}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              showSettings
                ? "border-[#244B43] bg-[#E2EEE6] text-[#244B43]"
                : "border-[#D8D4C5] bg-white text-[#1A2E29] hover:bg-[#F3F0E5]"
            }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>Visual Settings</span>
          </button>

          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            className="inline-flex items-center gap-1.5 rounded-full border border-[#D8D4C5] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#244B43] hover:bg-[#F3F0E5]"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Fullscreen</span>
          </button>
        </div>
      </div>

      {/* Report-Linked Simulation Banner */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#2B3F39]/20 bg-[#F3F0E5] px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#244B43] px-2.5 py-0.5 text-[11px] font-semibold text-white">
            <Activity className="h-3 w-3" />
            <span>{reportProfile.summaryLabel}</span>
          </span>
          {reportProfile.highlights.map((h) => (
            <span
              key={h}
              className="rounded-full border border-[#D8D4C5] bg-white px-2.5 py-0.5 text-[11px] text-[#4A5D58]"
            >
              {h}
            </span>
          ))}
        </div>
        {activeReport && (
          <button
            type="button"
            onClick={syncSimulationToReport}
            className="rounded-full border border-[#2B3F39]/25 bg-white px-3 py-1 text-[11px] font-semibold text-[#244B43] hover:bg-[#E2EEE6]"
          >
            Sync to Report
          </button>
        )}
      </div>

      {/* Main 3D Viewport + Inspector */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-8">
          <div
            ref={viewportStageRef}
            className={
              isFullscreen
                ? "fixed inset-0 z-50 h-screen w-screen overflow-hidden bg-[#12090D]"
                : "relative h-[30rem] overflow-hidden rounded-3xl border border-[#2B3F39]/30 bg-[#12090D] shadow-lg"
            }
          >
            <BloodSceneCanvas
              layers={layers}
              settings={
                hideControls ? { ...settings, showLabels: false } : settings
              }
              paused={paused}
              clotStage={clotStage}
              cameraPreset={cameraPreset}
              cameraResetNonce={cameraResetNonce}
              selectedLayer={selectedLayer}
              onSelectComponent={(key) => setSelectedLayer(key)}
            />

            {/* Floating Camera & View Controls (Top-Right inside Canvas) */}
            {!hideControls ? (
              <div className="absolute right-3 top-3 z-20 flex flex-wrap items-center gap-1.5 rounded-full border border-white/15 bg-black/65 p-1 backdrop-blur-sm">
                {isFullscreen && (
                  <>
                    <select
                      aria-label="Fullscreen visualization mode"
                      value={mode}
                      onChange={(e) => applyMode(e.target.value as VisualizationModeId)}
                      className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-medium text-white outline-none"
                    >
                      {Object.values(VISUALIZATION_MODES).map((m) => (
                        <option key={m.id} value={m.id} className="text-[#1A2E29]">
                          {m.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setPaused((p) => !p)}
                      className="inline-flex items-center gap-1 rounded-full bg-[#244B43] px-2.5 py-1 text-[11px] font-semibold text-white"
                    >
                      {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                      <span>{paused ? "Play" : "Pause"}</span>
                    </button>
                  </>
                )}

                {(
                  [
                    { id: "overview", label: "Overview" },
                    { id: "microscope", label: "Microscope" },
                    { id: "cross_section", label: "Cross-Section" },
                  ] as const
                ).map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => {
                      setCameraPreset(cam.id);
                      setCameraResetNonce((n) => n + 1);
                    }}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${
                      cameraPreset === cam.id
                        ? "bg-[#397F79] text-white"
                        : "text-white/80 hover:text-white"
                    }`}
                  >
                    {cam.label}
                  </button>
                ))}

                <button
                  type="button"
                  onClick={() => {
                    setCameraPreset("overview");
                    setCameraResetNonce((n) => n + 1);
                  }}
                  title="Reset camera"
                  className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] text-white hover:bg-white/25"
                >
                  <Camera className="h-3 w-3" />
                  <span>Reset</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowSettings((s) => !s)}
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium ${
                    showSettings
                      ? "bg-[#E2EEE6] text-[#244B43]"
                      : "bg-white/15 text-white hover:bg-white/25"
                  }`}
                >
                  <Sliders className="h-3 w-3" />
                  <span>Settings</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowSettings(false);
                    setHideControls(true);
                  }}
                  title="Hide controls for unobstructed view"
                  className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] text-white hover:bg-white/25"
                >
                  <EyeOff className="h-3 w-3" />
                  <span>Hide Settings</span>
                </button>

                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  title={isFullscreen ? "Exit fullscreen" : "Enter fullscreen"}
                  className="inline-flex items-center gap-1 rounded-full bg-[#397F79] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#244B43]"
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-3 w-3" />
                  ) : (
                    <Maximize2 className="h-3 w-3" />
                  )}
                  <span>{isFullscreen ? "Exit" : "Fullscreen"}</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setHideControls(false)}
                className="absolute right-3 top-3 z-20 inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-black/50 px-3 py-1.5 text-[11px] font-semibold text-white/90 backdrop-blur-sm hover:bg-black/75"
              >
                <Eye className="h-3.5 w-3.5" />
                <span>Show Settings</span>
              </button>
            )}

            {/* Fullscreen Left Compact Inspector & Report Context */}
            {isFullscreen && !hideControls && inspectedInfo && (
              <div className="absolute left-4 top-4 z-20 max-h-[65vh] w-72 overflow-y-auto rounded-2xl border border-white/15 bg-[#F8F7F0]/92 p-4 text-xs shadow-xl backdrop-blur-md">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="rounded-full bg-[#DCEDEA] px-2 py-0.5 text-[10px] font-bold uppercase text-[#244B43]">
                      {inspectedInfo.category}
                    </span>
                    <h3 className="mt-1 font-editorial text-base font-bold text-[#244B43]">
                      {inspectedInfo.name}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedLayer(null)}
                    className="rounded p-1 text-[#4A5D58] hover:bg-black/5"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-[#1A2E29]">
                  {inspectedInfo.functionDesc}
                </p>
                {inspectedReadings.length > 0 && (
                  <div className="mt-3 space-y-1.5 border-t border-[#D8D4C5] pt-2">
                    <p className="text-[10px] font-bold uppercase text-[#4A5D58]">
                      Your Report Values
                    </p>
                    {inspectedReadings.map((r) => (
                      <div
                        key={r.canonical_name}
                        className="flex items-center justify-between rounded-lg bg-white px-2.5 py-1.5"
                      >
                        <div>
                          <p className="font-semibold text-[#1A2E29]">{r.display_name}</p>
                          <p className="font-mono text-[10px] text-[#4A5D58]">
                            {formatNumericValue(r.value)} {r.unit}
                          </p>
                        </div>
                        <StatusBadge status={r.status} />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Fullscreen Bottom Quick-Layer Dock + Clotting Controls */}
            {isFullscreen && !hideControls && (
              <div className="absolute inset-x-4 bottom-4 z-20 space-y-2 rounded-2xl border border-white/15 bg-black/65 p-3 backdrop-blur-md">
                {layers.clotting && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/15 pb-2">
                    <span className="text-[11px] font-semibold text-[#E9DFC9]">
                      {CLOT_STAGES[clotStage - 1].title}
                    </span>
                    <div className="flex gap-1.5">
                      {CLOT_STAGES.map((st) => (
                        <button
                          key={st.stage}
                          type="button"
                          onClick={() => setClotStage(st.stage)}
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                            clotStage === st.stage
                              ? "bg-[#397F79] text-white"
                              : "bg-white/15 text-white/85"
                          }`}
                        >
                          Stage {st.stage}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMode("custom");
                      setLayers({ ...ALL_LAYERS_TRUE });
                    }}
                    className="rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-white/25"
                  >
                    All Layers
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode("custom");
                      setLayers({ ...ALL_LAYERS_FALSE });
                    }}
                    className="rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-white/25"
                  >
                    Clear
                  </button>
                  {activeReport && (
                    <button
                      type="button"
                      onClick={syncSimulationToReport}
                      className="rounded-full bg-[#397F79] px-2.5 py-1 text-[10px] font-semibold text-white"
                    >
                      Sync to Report
                    </button>
                  )}
                  <div className="h-4 w-px bg-white/20" />
                  {LAYER_GROUPS.flatMap((g) => g.items).map((item) => {
                    const active = layers[item.key];
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => toggleLayer(item.key)}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-medium transition-colors ${
                          active
                            ? "bg-white text-[#1A2E29]"
                            : "bg-white/10 text-white/70 hover:bg-white/20"
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: item.color }}
                        />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Right-Side Visual Settings Overlay when in Fullscreen */}
            {isFullscreen && showSettings && !hideControls && settingsDrawerContent}
          </div>

          {/* Clot Formation Interactive Sequence Controls */}
          {layers.clotting && (
            <div className="rounded-2xl border border-[#2B3F39]/25 bg-[#E9DFC9] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-[#244B43]">
                  Educational Clot Formation Sequence (Simplified Model)
                </p>
                <div className="flex gap-1.5">
                  {CLOT_STAGES.map((st) => (
                    <button
                      key={st.stage}
                      type="button"
                      onClick={() => setClotStage(st.stage)}
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                        clotStage === st.stage
                          ? "bg-[#244B43] text-white"
                          : "bg-white/80 text-[#244B43]"
                      }`}
                    >
                      Stage {st.stage}
                    </button>
                  ))}
                </div>
              </div>
              <p className="mt-2 text-xs text-[#1A2E29]">
                <strong>{CLOT_STAGES[clotStage - 1].title}:</strong>{" "}
                {CLOT_STAGES[clotStage - 1].desc}
              </p>
            </div>
          )}

          {/* Multi-Selection Layer Controls */}
          <div className="med-card-outlined rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E0D3] pb-3">
              <div>
                <h2 className="font-editorial text-lg font-bold text-[#244B43]">
                  Multi-Layer Component Controls
                </h2>
                <p className="text-[11px] text-[#6E7F7A]">
                  Enable any combination of cellular, plasma, and molecular layers simultaneously.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setMode("custom");
                    setLayers({ ...ALL_LAYERS_TRUE });
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-[#D8D4C5] bg-white px-2.5 py-1 font-medium text-[#244B43] hover:bg-[#F3F0E5]"
                >
                  <CheckSquare className="h-3 w-3" />
                  <span>Select All</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode("custom");
                    setLayers({ ...ALL_LAYERS_FALSE });
                  }}
                  className="inline-flex items-center gap-1 rounded-full border border-[#D8D4C5] bg-white px-2.5 py-1 font-medium text-[#4A5D58] hover:bg-[#F3F0E5]"
                >
                  <Square className="h-3 w-3" />
                  <span>Clear All</span>
                </button>
                <button
                  type="button"
                  onClick={() => applyMode("normal")}
                  className="inline-flex items-center gap-1 rounded-full border border-[#D8D4C5] bg-white px-2.5 py-1 font-medium text-[#4A5D58] hover:bg-[#F3F0E5]"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>Reset</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveCustomView}
                  className="inline-flex items-center gap-1 rounded-full border border-[#D8D4C5] bg-[#E2EEE6] px-2.5 py-1 font-semibold text-[#244B43]"
                >
                  <Save className="h-3 w-3" />
                  <span>Save View</span>
                </button>
                <button
                  type="button"
                  onClick={handleRestoreCustomView}
                  className="rounded-full border border-[#D8D4C5] bg-white px-2.5 py-1 font-medium text-[#244B43]"
                >
                  Restore View
                </button>
              </div>
            </div>

            {savedNotice && (
              <p className="rounded-xl bg-[#E2EEE6] px-3 py-1.5 text-xs font-medium text-[#244B43]">
                {savedNotice}
              </p>
            )}

            <div className="space-y-3">
              {LAYER_GROUPS.map((group) => {
                const collapsed = Boolean(collapsedGroups[group.title]);
                return (
                  <div key={group.title} className="rounded-xl border border-[#E4E0D3] bg-[#FAF9F4] p-3">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedGroups((prev) => ({
                          ...prev,
                          [group.title]: !collapsed,
                        }))
                      }
                      className="flex w-full items-center justify-between text-xs font-bold uppercase tracking-wider text-[#4A5D58]"
                    >
                      <span>{group.title}</span>
                      {collapsed ? (
                        <ChevronRight className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                    </button>
                    {!collapsed && (
                      <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {group.items.map((item) => {
                          const active = layers[item.key];
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => {
                                toggleLayer(item.key);
                                setSelectedLayer(item.key);
                              }}
                              className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs font-medium transition-colors ${
                                active
                                  ? "border-[#2B3F39]/35 bg-white text-[#1A2E29] shadow-xs"
                                  : "border-transparent bg-white/50 text-[#6E7F7A] hover:bg-white"
                              }`}
                            >
                              <span
                                className="h-2.5 w-2.5 shrink-0 rounded-full"
                                style={{
                                  backgroundColor: item.color,
                                  opacity: active ? 1 : 0.35,
                                }}
                              />
                              <span className="truncate">{item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right Inspector Column */}
        <div className="space-y-4 lg:col-span-4">
          {inspectedInfo ? (
            <div className="med-card-outlined rounded-2xl p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="rounded-full bg-[#DCEDEA] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#244B43]">
                    {inspectedInfo.category}
                  </span>
                  <h3 className="mt-1.5 font-editorial text-xl font-bold text-[#244B43]">
                    {inspectedInfo.name}
                  </h3>
                  <p className="text-xs text-[#6E7F7A]">{inspectedInfo.subtype}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedLayer(null)}
                  className="rounded-lg p-1 text-[#6E7F7A] hover:bg-[#F3F0E5]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2.5 text-xs text-[#4A5D58]">
                <div className="rounded-xl border border-[#E4E0D3] bg-[#FAF9F4] p-3">
                  <p className="font-semibold text-[#1A2E29]">Structure & Size</p>
                  <p className="mt-0.5">{inspectedInfo.structure}</p>
                  <p className="mt-1 font-mono text-[11px] text-[#397F79]">
                    {inspectedInfo.sizeNote} · {inspectedInfo.abundance}
                  </p>
                </div>

                <div>
                  <p className="font-semibold text-[#1A2E29]">Biological Function</p>
                  <p className="mt-0.5 leading-relaxed">{inspectedInfo.functionDesc}</p>
                </div>

                {inspectedInfo.subNotes && (
                  <div className="rounded-xl border border-[#E4E0D3] bg-[#DCE7EF]/50 p-3">
                    <p className="font-semibold text-[#244B43]">Subtype Context</p>
                    <ul className="mt-1 list-disc space-y-1 pl-4">
                      {inspectedInfo.subNotes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  </div>
                )}

                <div>
                  <p className="font-semibold text-[#1A2E29]">Clinical Lab Context</p>
                  <p className="mt-0.5">{inspectedInfo.clinicalContext}</p>
                </div>

                {/* Live Report Measurements for this Component */}
                <div className="border-t border-[#E4E0D3] pt-3">
                  <p className="font-semibold text-[#244B43]">
                    Your Related Report Measurements
                  </p>
                  {inspectedReadings.length > 0 ? (
                    <div className="mt-2 space-y-2">
                      {inspectedReadings.map((r) => (
                        <div
                          key={r.canonical_name}
                          className="flex items-center justify-between rounded-xl border border-[#E4E0D3] bg-[#FAF9F4] p-2.5"
                        >
                          <div>
                            <p className="font-semibold text-[#1A2E29]">
                              {r.display_name}
                            </p>
                            <p className="font-mono text-[11px] text-[#4A5D58]">
                              {formatNumericValue(r.value)} {r.unit} (
                              {formatReferenceRange(r.ref_min, r.ref_max)})
                            </p>
                          </div>
                          <StatusBadge status={r.status} />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-1 italic text-[#6E7F7A]">
                      No matching measurements in current active report.
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div className="med-card rounded-2xl p-6 text-center text-xs text-[#6E7F7A]">
              <Info className="mx-auto h-6 w-6 text-[#397F79]" />
              <p className="mt-2 font-semibold text-[#1A2E29]">
                Click any cell or particle in the 3D viewport to inspect it
              </p>
              <p className="mt-1">
                Rotate with drag, zoom with scroll, or choose a layer chip below.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Right-Side Slide-Over Visual Settings Drawer (Normal Mode) */}
      {!isFullscreen && showSettings && settingsDrawerContent}

      {/* Dedicated Your Blood Profile Panel */}
      <YourBloodProfilePanel
        activeReport={activeReport}
        passportItems={passportItems}
        onOpenPassport={() => onNavigate("passport")}
        onOpenReport={() => onNavigate("breakdown")}
      />
    </div>
  );
}
