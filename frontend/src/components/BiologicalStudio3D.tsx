"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Camera,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Info,
  Layers,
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
  DEFAULT_LAYERS,
  DEFAULT_VISUAL_SETTINGS,
  LAYER_GROUPS,
  VISUALIZATION_MODES,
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
  const [mode, setMode] = useState<VisualizationModeId>("normal");
  const [layers, setLayers] = useState<LayerSelectionMap>({ ...DEFAULT_LAYERS });
  const [settings, setSettings] = useState<StudioVisualSettings>({
    ...DEFAULT_VISUAL_SETTINGS,
  });
  const [paused, setPaused] = useState(false);
  const [clotStage, setClotStage] = useState<number>(1);
  const [cameraPreset, setCameraPreset] = useState<CameraPresetId>("overview");
  const [cameraResetNonce, setCameraResetNonce] = useState(0);
  const [selectedLayer, setSelectedLayer] = useState<BloodLayerKey | null>("rbc");
  const [showSettings, setShowSettings] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [passportItems, setPassportItems] = useState<PassportSummaryItem[]>([]);

  useEffect(() => {
    fetchPassportList().then(setPassportItems).catch(() => {});
  }, [activeReport?.report_id]);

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

  function toggleLayer(key: BloodLayerKey) {
    setMode("custom");
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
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

  return (
    <div className="space-y-6">
      {/* Studio Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[#D8D4C5] pb-5">
        <div>
          <h1 className="font-editorial text-3xl font-bold text-[#244B43]">
            3D Biological Studio
          </h1>
          <p className="mt-1 max-w-2xl text-xs text-[#4A5D58]">
            Interactive multi-layer blood composition explorer. This 3D scene is
            an educational biological simulation and does not represent a direct
            microscopic scan of your blood.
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
            className="inline-flex items-center gap-1.5 rounded-full border border-[#D8D4C5] bg-white px-3.5 py-1.5 text-xs font-medium text-[#1A2E29] hover:bg-[#F3F0E5]"
          >
            <Sliders className="h-3.5 w-3.5" />
            <span>Visual Settings</span>
          </button>
        </div>
      </div>

      {/* Main 3D Viewport + Inspector */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-3 lg:col-span-8">
          <div className="relative h-[30rem] overflow-hidden rounded-3xl border border-[#2B3F39]/30 bg-[#12090D] shadow-lg">
            <BloodSceneCanvas
              layers={layers}
              settings={settings}
              paused={paused}
              clotStage={clotStage}
              cameraPreset={cameraPreset}
              cameraResetNonce={cameraResetNonce}
              selectedLayer={selectedLayer}
              onSelectComponent={(key) => setSelectedLayer(key)}
            />

            {/* Floating Camera Controls */}
            <div className="absolute right-3 top-3 flex flex-wrap items-center gap-1.5 rounded-full border border-white/15 bg-black/60 p-1 backdrop-blur-sm">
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
            </div>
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
              <p className="text-xs font-semibold text-[#397F79]">{savedNotice}</p>
            )}

            <div className="space-y-3">
              {LAYER_GROUPS.map((group) => {
                const collapsed = Boolean(collapsedGroups[group.title]);
                return (
                  <div key={group.title} className="space-y-2">
                    <button
                      type="button"
                      onClick={() =>
                        setCollapsedGroups((prev) => ({
                          ...prev,
                          [group.title]: !collapsed,
                        }))
                      }
                      className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#6E7F7A]"
                    >
                      {collapsed ? (
                        <ChevronRight className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" />
                      )}
                      <span>{group.title}</span>
                    </button>

                    {!collapsed && (
                      <div className="flex flex-wrap gap-2">
                        {group.items.map((item) => {
                          const active = layers[item.key];
                          return (
                            <button
                              key={item.key}
                              type="button"
                              aria-pressed={active}
                              onClick={() => {
                                toggleLayer(item.key);
                                setSelectedLayer(item.key);
                              }}
                              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-all ${
                                active
                                  ? "border-[#244B43] bg-[#E2EEE6] font-semibold text-[#244B43]"
                                  : "border-[#D8D4C5] bg-[#FAF9F4] text-[#6E7F7A] hover:bg-white"
                              }`}
                            >
                              <span
                                className="h-2.5 w-2.5 rounded-full"
                                style={{ backgroundColor: item.color }}
                              />
                              <span>{item.label}</span>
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

        {/* Right Panel: Interactive Cell Inspector & Visual Settings */}
        <div className="space-y-4 lg:col-span-4">
          {inspectedInfo ? (
            <div className="med-card-outlined rounded-2xl p-5 space-y-4">
              <div className="flex items-start justify-between gap-2 border-b border-[#E4E0D3] pb-3">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DCEDEA] px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#244B43]">
                    {inspectedInfo.category}
                  </span>
                  <h2 className="mt-2 font-editorial text-xl font-bold text-[#244B43]">
                    {inspectedInfo.name}
                  </h2>
                  <p className="text-xs text-[#6E7F7A]">{inspectedInfo.subtype}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedLayer(null)}
                  aria-label="Close inspector"
                  className="rounded-lg p-1 text-[#6E7F7A] hover:bg-[#F3F0E5]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-2.5 text-xs text-[#4A5D58]">
                <div className="rounded-xl bg-[#FAF9F4] p-3 border border-[#E4E0D3]">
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

          {showSettings && (
            <div className="med-card-outlined rounded-2xl p-5 space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-[#E4E0D3] pb-2">
                <h3 className="font-editorial text-base font-bold text-[#244B43]">
                  Visual Simulation Settings
                </h3>
                <button
                  type="button"
                  onClick={() => setSettings({ ...DEFAULT_VISUAL_SETTINGS })}
                  className="text-[11px] font-semibold text-[#397F79] hover:underline"
                >
                  Reset
                </button>
              </div>
              <p className="text-[11px] text-[#6E7F7A]">
                Affects 3D appearance only — never alters clinical lab calculations.
              </p>

              {(
                [
                  { key: "cellDensity", label: "Cell Density", min: 0.4, max: 1.4, step: 0.1 },
                  { key: "animationSpeed", label: "Flow Speed", min: 0.2, max: 2.0, step: 0.1 },
                  { key: "particleDensity", label: "Molecular Density", min: 0.3, max: 1.5, step: 0.1 },
                  { key: "scale", label: "Cell Scale", min: 0.7, max: 1.3, step: 0.05 },
                  { key: "lightingIntensity", label: "Lighting", min: 0.5, max: 1.6, step: 0.1 },
                  { key: "cameraSensitivity", label: "Camera Sensitivity", min: 0.4, max: 1.8, step: 0.1 },
                ] as const
              ).map((ctrl) => (
                <label key={ctrl.key} className="block">
                  <div className="flex justify-between font-medium text-[#4A5D58]">
                    <span>{ctrl.label}</span>
                    <span className="font-mono">{settings[ctrl.key]}x</span>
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
                    className="mt-1 w-full accent-[#244B43]"
                  />
                </label>
              ))}

              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="text-[#4A5D58]">
                  Quality Preset
                  <select
                    value={settings.quality}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        quality: e.target.value as QualityPresetId,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-[#D8D4C5] bg-white px-2 py-1"
                  >
                    <option value="auto">Automatic</option>
                    <option value="low">Low</option>
                    <option value="balanced">Balanced</option>
                    <option value="high">High</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 pt-4 text-[#4A5D58]">
                  <input
                    type="checkbox"
                    checked={settings.showLabels}
                    onChange={(e) =>
                      setSettings((prev) => ({ ...prev, showLabels: e.target.checked }))
                    }
                    className="accent-[#244B43]"
                  />
                  <span>Show Overlay Chips</span>
                </label>
              </div>
            </div>
          )}
        </div>
      </div>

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
