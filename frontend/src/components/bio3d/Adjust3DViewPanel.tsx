"use client";

import { useState } from "react";
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Crosshair,
  Eye,
  Lock,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Unlock,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  DEFAULT_VISUAL_SETTINGS,
  VIEW_PRESETS,
  type BackgroundThemeMode,
  type RenderResolutionMode,
  type StudioVisualSettings,
  type ToneMappingMode,
  type ViewPresetId,
} from "./bloodKnowledge";
import type { SceneViewAction } from "./BloodSceneCanvas";

interface Adjust3DViewPanelProps {
  settings: StudioVisualSettings;
  onChange: (next: StudioVisualSettings) => void;
  onResetAll: () => void;
  onCancel: () => void;
  onApplyClose: () => void;
  paused: boolean;
  onTogglePause: () => void;
  onResetCamera: () => void;
  onViewAction: (type: SceneViewAction["type"]) => void;
  hasSelectedComponent: boolean;
  customPresetSaved: StudioVisualSettings | null;
  onSaveCustomPreset: (s: StudioVisualSettings) => void;
}

type SectionId =
  | "basic"
  | "colour"
  | "highlights"
  | "lighting"
  | "detail"
  | "background"
  | "quality";

interface SliderRowProps {
  label: string;
  tooltip: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  defaultValue: number;
  onChange: (val: number) => void;
}

function SliderRow({
  label,
  tooltip,
  value,
  min,
  max,
  step,
  unit = "",
  defaultValue,
  onChange,
}: SliderRowProps) {
  const formatted =
    step < 1 ? value.toFixed(step <= 0.05 ? 2 : 1) : Math.round(value).toString();
  const isModified = Math.abs(value - defaultValue) > step * 0.5;
  return (
    <div className="space-y-1" title={tooltip}>
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-medium text-ink-secondary">{label}</span>
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-[11px] text-ink-primary">
            {formatted}
            {unit}
          </span>
          {isModified && (
            <button
              type="button"
              onClick={() => onChange(defaultValue)}
              title={`Reset ${label} to default`}
              className="rounded p-0.5 text-ink-muted hover:bg-surface-hover hover:text-ink-primary"
            >
              <RotateCcw className="h-2.5 w-2.5" />
            </button>
          )}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-1.5 w-full cursor-pointer accent-[#244B43]"
      />
    </div>
  );
}

export function Adjust3DViewPanel({
  settings,
  onChange,
  onResetAll,
  onCancel,
  onApplyClose,
  paused,
  onTogglePause,
  onResetCamera,
  onViewAction,
  hasSelectedComponent,
  customPresetSaved,
  onSaveCustomPreset,
}: Adjust3DViewPanelProps) {
  const [openSections, setOpenSections] = useState<Record<SectionId, boolean>>({
    basic: true,
    colour: false,
    highlights: false,
    lighting: true,
    detail: false,
    background: false,
    quality: false,
  });
  const [savedToast, setSavedToast] = useState(false);

  const toggleSection = (id: SectionId) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const updateField = <K extends keyof StudioVisualSettings>(
    key: K,
    val: StudioVisualSettings[K]
  ) => {
    onChange({
      ...settings,
      presetId: "custom",
      [key]: val,
      // Keep legacy mirror fields synced
      ...(key === "ambientLight"
        ? { lightingIntensity: Number(val) / 100 }
        : {}),
      ...(key === "backgroundBrightness"
        ? { backgroundIntensity: Number(val) / 26 }
        : {}),
    });
  };

  const resetSection = (keys: Array<keyof StudioVisualSettings>) => {
    const patch: Partial<StudioVisualSettings> = { presetId: "custom" };
    for (const k of keys) {
      (patch as Record<string, unknown>)[k] = DEFAULT_VISUAL_SETTINGS[k];
    }
    onChange({ ...settings, ...patch });
  };

  const applyPreset = (id: ViewPresetId) => {
    if (id === "custom") {
      if (customPresetSaved) {
        onChange({ ...customPresetSaved, presetId: "custom" });
      }
      return;
    }
    const found = VIEW_PRESETS.find((p) => p.id === id);
    if (!found) return;
    onChange({ ...DEFAULT_VISUAL_SETTINGS, ...found.patch, presetId: id });
  };

  const handleSaveCustom = () => {
    onSaveCustomPreset({ ...settings, presetId: "custom" });
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1800);
  };

  const renderSectionHeader = (
    id: SectionId,
    title: string,
    resetKeys: Array<keyof StudioVisualSettings>
  ) => (
    <div className="flex items-center justify-between border-b border-border/60 pb-1.5">
      <button
        type="button"
        onClick={() => toggleSection(id)}
        className="flex flex-1 items-center gap-1.5 text-left text-xs font-bold uppercase tracking-wider text-ink-primary"
      >
        {openSections[id] ? (
          <ChevronDown className="h-3.5 w-3.5 text-brand" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 text-ink-muted" />
        )}
        <span>{title}</span>
      </button>
      <button
        type="button"
        onClick={() => resetSection(resetKeys)}
        className="text-[10px] font-semibold text-ink-muted hover:text-brand"
      >
        Reset
      </button>
    </div>
  );

  return (
    <div
      className="flex h-full flex-col bg-surface text-ink-primary"
      data-testid="adjust-3d-view-panel"
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4 text-brand" />
          <div>
            <h4 className="font-editorial text-sm font-bold leading-tight">
              Adjust 3D View
            </h4>
            <p className="text-[10px] text-ink-muted">
              Real-time optical &amp; rendering studio — clinical math unchanged
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onApplyClose}
          aria-label="Close Adjust 3D View"
          className="rounded-lg p-1 text-ink-muted hover:bg-surface-hover hover:text-ink-primary"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-3">
        {/* Presets */}
        <div className="space-y-2 rounded-xl border border-border bg-surface-muted/40 p-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-ink-secondary">
              Studio Presets
            </span>
            <button
              type="button"
              onClick={handleSaveCustom}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-surface px-2 py-0.5 text-[10px] font-semibold text-ink-primary hover:border-brand/40"
            >
              {savedToast ? (
                <>
                  <Check className="h-3 w-3 text-emerald-600" />
                  Saved
                </>
              ) : (
                <>
                  <Bookmark className="h-3 w-3 text-brand" />
                  Save Custom
                </>
              )}
            </button>
          </div>

          <select
            aria-label="3D View Preset"
            value={settings.presetId}
            onChange={(e) => applyPreset(e.target.value as ViewPresetId)}
            className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-primary focus:border-brand focus:outline-none"
          >
            {VIEW_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
            <option value="custom">
              Custom{customPresetSaved ? " (Saved)" : ""}
            </option>
          </select>

          <p className="text-[10px] leading-snug text-ink-muted">
            {VIEW_PRESETS.find((p) => p.id === settings.presetId)?.description ??
              "Custom fine-tuned optical & rendering profile."}
          </p>
        </div>

        {/* Component Colour Lock */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-brand/25 bg-brand/5 px-3 py-2.5">
          <div className="flex items-start gap-2">
            {settings.preserveComponentColours ? (
              <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" />
            ) : (
              <Unlock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
            )}
            <div>
              <p className="text-xs font-semibold text-ink-primary">
                Component Colour Lock
              </p>
              <p className="text-[10px] leading-snug text-ink-muted">
                Preserves exact assigned biological &amp; legend colours across
                movement and hue shifts.
              </p>
            </div>
          </div>
          <input
            type="checkbox"
            aria-label="Component Colour Lock"
            checked={settings.preserveComponentColours}
            onChange={(e) =>
              onChange({
                ...settings,
                preserveComponentColours: e.target.checked,
              })
            }
            className="h-4 w-4 cursor-pointer accent-brand"
          />
        </div>

        {/* Advanced Camera & View Quick Actions */}
        <div className="space-y-2 rounded-xl border border-border bg-surface p-3">
          <span className="block text-[10px] font-bold uppercase tracking-wider text-ink-muted">
            Camera &amp; View Options
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={onResetCamera}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-border px-2 py-1 text-[10px] font-semibold hover:bg-surface-hover"
            >
              <RotateCcw className="h-3 w-3" /> Reset
            </button>
            <button
              type="button"
              onClick={() => onViewAction("rotate_left")}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-border px-2 py-1 text-[10px] font-semibold hover:bg-surface-hover"
            >
              <RotateCcw className="h-3 w-3" /> Rotate L
            </button>
            <button
              type="button"
              onClick={() => onViewAction("rotate_right")}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-border px-2 py-1 text-[10px] font-semibold hover:bg-surface-hover"
            >
              <RotateCw className="h-3 w-3" /> Rotate R
            </button>
            <button
              type="button"
              onClick={() => onViewAction("zoom_in")}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-border px-2 py-1 text-[10px] font-semibold hover:bg-surface-hover"
            >
              <ZoomIn className="h-3 w-3" /> Zoom +
            </button>
            <button
              type="button"
              onClick={() => onViewAction("zoom_out")}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-border px-2 py-1 text-[10px] font-semibold hover:bg-surface-hover"
            >
              <ZoomOut className="h-3 w-3" /> Zoom -
            </button>
            <button
              type="button"
              onClick={onTogglePause}
              className="inline-flex items-center justify-center gap-1 rounded-lg border border-border px-2 py-1 text-[10px] font-semibold hover:bg-surface-hover"
            >
              {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
              {paused ? "Play" : "Pause"}
            </button>
          </div>
          {hasSelectedComponent && (
            <button
              type="button"
              onClick={() => onViewAction("focus_selected")}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-brand/30 bg-brand/5 px-2.5 py-1 text-[11px] font-semibold text-brand hover:bg-brand/10"
            >
              <Crosshair className="h-3.5 w-3.5" /> Focus Selected Component
            </button>
          )}
          <div className="grid grid-cols-2 gap-1.5 pt-1 text-[11px]">
            <label className="flex cursor-pointer items-center justify-between rounded-md border border-border/60 px-2 py-1">
              <span>Labels</span>
              <input
                type="checkbox"
                checked={settings.showLabels}
                onChange={(e) => updateField("showLabels", e.target.checked)}
                className="accent-brand"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between rounded-md border border-border/60 px-2 py-1">
              <span>Outlines</span>
              <input
                type="checkbox"
                checked={settings.showOutlines}
                onChange={(e) => updateField("showOutlines", e.target.checked)}
                className="accent-brand"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between rounded-md border border-border/60 px-2 py-1">
              <span>Vessel Guides</span>
              <input
                type="checkbox"
                checked={settings.showGuides}
                onChange={(e) => updateField("showGuides", e.target.checked)}
                className="accent-brand"
              />
            </label>
            <label className="flex cursor-pointer items-center justify-between rounded-md border border-border/60 px-2 py-1">
              <span>Env FX</span>
              <input
                type="checkbox"
                checked={settings.enableEnvEffects}
                onChange={(e) => updateField("enableEnvEffects", e.target.checked)}
                className="accent-brand"
              />
            </label>
          </div>
        </div>

        {/* 1. Basic Adjustments */}
        <div className="space-y-2.5">
          {renderSectionHeader("basic", "1. Basic Adjustments", [
            "brightness",
            "exposure",
            "contrast",
            "saturation",
            "vibrance",
            "gamma",
          ])}
          {openSections.basic && (
            <div className="space-y-2.5 pt-1">
              <SliderRow
                label="Brightness"
                tooltip="Linear post-render luminance offset"
                value={settings.brightness}
                min={-100}
                max={100}
                step={1}
                defaultValue={DEFAULT_VISUAL_SETTINGS.brightness}
                onChange={(v) => updateField("brightness", v)}
              />
              <SliderRow
                label="Exposure"
                tooltip="Photographic EV stops (2^EV)"
                value={settings.exposure}
                min={-2}
                max={2}
                step={0.05}
                unit=" EV"
                defaultValue={DEFAULT_VISUAL_SETTINGS.exposure}
                onChange={(v) => updateField("exposure", v)}
              />
              <SliderRow
                label="Contrast"
                tooltip="Midtone slope expansion or compression"
                value={settings.contrast}
                min={-100}
                max={100}
                step={1}
                defaultValue={DEFAULT_VISUAL_SETTINGS.contrast}
                onChange={(v) => updateField("contrast", v)}
              />
              <SliderRow
                label="Saturation"
                tooltip="Global colour intensity"
                value={settings.saturation}
                min={-100}
                max={100}
                step={1}
                defaultValue={DEFAULT_VISUAL_SETTINGS.saturation}
                onChange={(v) => updateField("saturation", v)}
              />
              <SliderRow
                label="Vibrance"
                tooltip="Selective boost for less-saturated tones"
                value={settings.vibrance}
                min={-100}
                max={100}
                step={1}
                defaultValue={DEFAULT_VISUAL_SETTINGS.vibrance}
                onChange={(v) => updateField("vibrance", v)}
              />
              <SliderRow
                label="Gamma"
                tooltip="Non-linear midtone luminance curve"
                value={settings.gamma}
                min={0.6}
                max={1.8}
                step={0.05}
                defaultValue={DEFAULT_VISUAL_SETTINGS.gamma}
                onChange={(v) => updateField("gamma", v)}
              />
            </div>
          )}
        </div>

        {/* 2. Colour & Tone */}
        <div className="space-y-2.5">
          {renderSectionHeader("colour", "2. Colour & Tone", [
            "hueShift",
            "temperature",
            "tint",
            "colourBalance",
            "toneMappingMode",
            "whiteBalance",
          ])}
          {openSections.colour && (
            <div className="space-y-2.5 pt-1">
              <div className="space-y-1">
                <label className="text-[11px] font-medium text-ink-secondary">
                  Tone Mapping Mode
                </label>
                <select
                  value={settings.toneMappingMode}
                  onChange={(e) =>
                    updateField("toneMappingMode", e.target.value as ToneMappingMode)
                  }
                  className="w-full rounded-lg border border-border bg-surface px-2.5 py-1 text-xs"
                >
                  <option value="aces">ACES Filmic</option>
                  <option value="reinhard">Reinhard</option>
                  <option value="neutral">Khronos Neutral</option>
                  <option value="linear">Linear</option>
                </select>
              </div>
              <SliderRow
                label="Hue Shift"
                tooltip="Global hue rotation (bypassed when Component Colour Lock is ON)"
                value={settings.hueShift}
                min={-180}
                max={180}
                step={1}
                unit="°"
                defaultValue={DEFAULT_VISUAL_SETTINGS.hueShift}
                onChange={(v) => updateField("hueShift", v)}
              />
              <SliderRow
                label="Temperature"
                tooltip="Warm amber vs. cool blue shift"
                value={settings.temperature}
                min={-100}
                max={100}
                step={1}
                defaultValue={DEFAULT_VISUAL_SETTINGS.temperature}
                onChange={(v) => updateField("temperature", v)}
              />
              <SliderRow
                label="Tint"
                tooltip="Green vs. magenta chromatic balance"
                value={settings.tint}
                min={-100}
                max={100}
                step={1}
                defaultValue={DEFAULT_VISUAL_SETTINGS.tint}
                onChange={(v) => updateField("tint", v)}
              />
              <SliderRow
                label="Colour Balance"
                tooltip="Midtone red/cyan chromatic shift"
                value={settings.colourBalance}
                min={-100}
                max={100}
                step={1}
                defaultValue={DEFAULT_VISUAL_SETTINGS.colourBalance}
                onChange={(v) => updateField("colourBalance", v)}
              />
              <SliderRow
                label="White Balance"
                tooltip="Fine neutral white calibration"
                value={settings.whiteBalance}
                min={-100}
                max={100}
                step={1}
                defaultValue={DEFAULT_VISUAL_SETTINGS.whiteBalance}
                onChange={(v) => updateField("whiteBalance", v)}
              />
            </div>
          )}
        </div>

        {/* 3. Highlights & Shadows */}
        <div className="space-y-2.5">
          {renderSectionHeader("highlights", "3. Highlights & Shadows", [
            "highlights",
            "shadows",
            "whites",
            "blacks",
            "blackPoint",
            "whitePoint",
            "shadowLift",
            "highlightRecovery",
          ])}
          {openSections.highlights && (
            <div className="space-y-2.5 pt-1">
              <SliderRow
                label="Highlights"
                tooltip="Bright region luminance adjustment"
                value={settings.highlights}
                min={-100}
                max={100}
                step={1}
                defaultValue={DEFAULT_VISUAL_SETTINGS.highlights}
                onChange={(v) => updateField("highlights", v)}
              />
              <SliderRow
                label="Shadows"
                tooltip="Dark region detail adjustment"
                value={settings.shadows}
                min={-100}
                max={100}
                step={1}
                defaultValue={DEFAULT_VISUAL_SETTINGS.shadows}
                onChange={(v) => updateField("shadows", v)}
              />
              <SliderRow
                label="Whites"
                tooltip="Upper tonal clipping threshold"
                value={settings.whites}
                min={-100}
                max={100}
                step={1}
                defaultValue={DEFAULT_VISUAL_SETTINGS.whites}
                onChange={(v) => updateField("whites", v)}
              />
              <SliderRow
                label="Blacks"
                tooltip="Deep shadow anchor"
                value={settings.blacks}
                min={-100}
                max={100}
                step={1}
                defaultValue={DEFAULT_VISUAL_SETTINGS.blacks}
                onChange={(v) => updateField("blacks", v)}
              />
              <SliderRow
                label="Black Point"
                tooltip="Minimum black floor"
                value={settings.blackPoint}
                min={0}
                max={40}
                step={1}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.blackPoint}
                onChange={(v) => updateField("blackPoint", v)}
              />
              <SliderRow
                label="White Point"
                tooltip="Maximum white ceiling"
                value={settings.whitePoint}
                min={60}
                max={100}
                step={1}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.whitePoint}
                onChange={(v) => updateField("whitePoint", v)}
              />
              <SliderRow
                label="Shadow Lift"
                tooltip="Raises dark intracellular detail without washing highlights"
                value={settings.shadowLift}
                min={0}
                max={100}
                step={1}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.shadowLift}
                onChange={(v) => updateField("shadowLift", v)}
              />
              <SliderRow
                label="Highlight Recovery"
                tooltip="Recovers specular detail on bright cell membranes"
                value={settings.highlightRecovery}
                min={0}
                max={100}
                step={1}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.highlightRecovery}
                onChange={(v) => updateField("highlightRecovery", v)}
              />
            </div>
          )}
        </div>

        {/* 4. Lighting & Ambience */}
        <div className="space-y-2.5">
          {renderSectionHeader("lighting", "4. Lighting & Ambience", [
            "ambientLight",
            "directionalLight",
            "lightingDirection",
            "specularReflection",
            "rimLighting",
            "shadowIntensity",
            "shadowSoftness",
          ])}
          {openSections.lighting && (
            <div className="space-y-2.5 pt-1">
              <SliderRow
                label="Ambient Light"
                tooltip="Neutral omnidirectional fill illumination"
                value={settings.ambientLight}
                min={0}
                max={200}
                step={2}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.ambientLight}
                onChange={(v) => updateField("ambientLight", v)}
              />
              <SliderRow
                label="Directional Light"
                tooltip="Primary key + balanced fill light intensity"
                value={settings.directionalLight}
                min={0}
                max={250}
                step={2}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.directionalLight}
                onChange={(v) => updateField("directionalLight", v)}
              />
              <SliderRow
                label="Lighting Direction"
                tooltip="Azimuth angle of the primary key light"
                value={settings.lightingDirection}
                min={0}
                max={360}
                step={5}
                unit="°"
                defaultValue={DEFAULT_VISUAL_SETTINGS.lightingDirection}
                onChange={(v) => updateField("lightingDirection", v)}
              />
              <SliderRow
                label="Specular Reflection"
                tooltip="Wet membrane clearcoat & lipid sheen"
                value={settings.specularReflection}
                min={0}
                max={100}
                step={1}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.specularReflection}
                onChange={(v) => updateField("specularReflection", v)}
              />
              <SliderRow
                label="Rim Lighting"
                tooltip="Neutral edge backlighting for 3D depth separation"
                value={settings.rimLighting}
                min={0}
                max={150}
                step={2}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.rimLighting}
                onChange={(v) => updateField("rimLighting", v)}
              />
              <SliderRow
                label="Shadow Intensity"
                tooltip="Cast shadow darkness"
                value={settings.shadowIntensity}
                min={0}
                max={100}
                step={2}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.shadowIntensity}
                onChange={(v) => updateField("shadowIntensity", v)}
              />
              <SliderRow
                label="Shadow Softness"
                tooltip="PCF shadow penumbra blur radius"
                value={settings.shadowSoftness}
                min={0}
                max={100}
                step={2}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.shadowSoftness}
                onChange={(v) => updateField("shadowSoftness", v)}
              />
            </div>
          )}
        </div>

        {/* 5. Detail & Sharpness */}
        <div className="space-y-2.5">
          {renderSectionHeader("detail", "5. Detail & Sharpness", [
            "sharpness",
            "clarity",
            "edgeDefinition",
            "depthBlur",
            "bloomGlow",
            "chromaticAberration",
          ])}
          {openSections.detail && (
            <div className="space-y-2.5 pt-1">
              <SliderRow
                label="Sharpness"
                tooltip="Micro-surface unsharp mask"
                value={settings.sharpness}
                min={0}
                max={100}
                step={1}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.sharpness}
                onChange={(v) => updateField("sharpness", v)}
              />
              <SliderRow
                label="Clarity"
                tooltip="Local midtone micro-contrast"
                value={settings.clarity}
                min={-50}
                max={100}
                step={1}
                defaultValue={DEFAULT_VISUAL_SETTINGS.clarity}
                onChange={(v) => updateField("clarity", v)}
              />
              <SliderRow
                label="Edge Definition"
                tooltip="Accentuates cell membrane contours"
                value={settings.edgeDefinition}
                min={0}
                max={100}
                step={1}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.edgeDefinition}
                onChange={(v) => updateField("edgeDefinition", v)}
              />
              <SliderRow
                label="Depth-of-Field Blur"
                tooltip="Optical microscope peripheral focus falloff"
                value={settings.depthBlur}
                min={0}
                max={100}
                step={1}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.depthBlur}
                onChange={(v) => updateField("depthBlur", v)}
              />
              <SliderRow
                label="Bloom / Glow"
                tooltip="Subtle optical glow on bright highlights"
                value={settings.bloomGlow}
                min={0}
                max={100}
                step={1}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.bloomGlow}
                onChange={(v) => updateField("bloomGlow", v)}
              />
              <SliderRow
                label="Chromatic Aberration"
                tooltip="Subtle optical lens dispersion at frame edges"
                value={settings.chromaticAberration}
                min={0}
                max={100}
                step={1}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.chromaticAberration}
                onChange={(v) => updateField("chromaticAberration", v)}
              />
            </div>
          )}
        </div>

        {/* 6. Background & Environment */}
        <div className="space-y-2.5">
          {renderSectionHeader("background", "6. Background & Environment", [
            "backgroundTheme",
            "customBackgroundHex",
            "backgroundBrightness",
            "fogDepth",
            "vignette",
            "vesselOpacity",
            "plasmaTint",
          ])}
          {openSections.background && (
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center gap-2">
                <div className="flex-1 space-y-1">
                  <label className="text-[11px] font-medium text-ink-secondary">
                    Background Theme
                  </label>
                  <select
                    value={settings.backgroundTheme}
                    onChange={(e) =>
                      updateField(
                        "backgroundTheme",
                        e.target.value as BackgroundThemeMode
                      )
                    }
                    className="w-full rounded-lg border border-border bg-surface px-2.5 py-1 text-xs"
                  >
                    <option value="natural">Natural</option>
                    <option value="dark">Dark Laboratory</option>
                    <option value="light">Brightfield Light</option>
                    <option value="clinical">Clinical Slate</option>
                    <option value="custom">Custom Colour</option>
                  </select>
                </div>
                {settings.backgroundTheme === "custom" && (
                  <div className="space-y-1">
                    <label className="block text-[11px] font-medium text-ink-secondary">
                      Pick
                    </label>
                    <input
                      type="color"
                      value={settings.customBackgroundHex}
                      onChange={(e) =>
                        updateField("customBackgroundHex", e.target.value)
                      }
                      className="h-7 w-10 cursor-pointer rounded border border-border bg-surface p-0.5"
                    />
                  </div>
                )}
              </div>
              <SliderRow
                label="Background Brightness"
                tooltip="Viewport backdrop luminance"
                value={settings.backgroundBrightness}
                min={0}
                max={100}
                step={1}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.backgroundBrightness}
                onChange={(v) => updateField("backgroundBrightness", v)}
              />
              <SliderRow
                label="Fog / Depth Haze"
                tooltip="Exponential volumetric depth attenuation"
                value={settings.fogDepth}
                min={0}
                max={100}
                step={1}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.fogDepth}
                onChange={(v) => updateField("fogDepth", v)}
              />
              <SliderRow
                label="Vignette"
                tooltip="Microscope eyepiece edge darkening"
                value={settings.vignette}
                min={0}
                max={100}
                step={1}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.vignette}
                onChange={(v) => updateField("vignette", v)}
              />
              <SliderRow
                label="Vessel Wall Opacity"
                tooltip="Translucent arterial lumen wall visibility"
                value={settings.vesselOpacity}
                min={0}
                max={100}
                step={1}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.vesselOpacity}
                onChange={(v) => updateField("vesselOpacity", v)}
              />
              <SliderRow
                label="Plasma Tint"
                tooltip="Warm physiological plasma ambiance"
                value={settings.plasmaTint}
                min={0}
                max={100}
                step={1}
                unit="%"
                defaultValue={DEFAULT_VISUAL_SETTINGS.plasmaTint}
                onChange={(v) => updateField("plasmaTint", v)}
              />
            </div>
          )}
        </div>

        {/* 7. Rendering Quality & Simulation */}
        <div className="space-y-2.5">
          {renderSectionHeader("quality", "7. Rendering Quality & Flow", [
            "antiAliasing",
            "renderResolution",
            "fpsLimit",
            "cellDensity",
            "animationSpeed",
            "particleDensity",
            "scale",
            "motionIntensity",
          ])}
          {openSections.quality && (
            <div className="space-y-2.5 pt-1">
              <label className="flex cursor-pointer items-center justify-between rounded-lg border border-border/70 px-2.5 py-1.5 text-xs">
                <span className="font-medium text-ink-secondary">
                  Anti-Aliasing (HiDPI)
                </span>
                <input
                  type="checkbox"
                  checked={settings.antiAliasing}
                  onChange={(e) => updateField("antiAliasing", e.target.checked)}
                  className="accent-brand"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-ink-secondary">
                    Render Resolution
                  </label>
                  <select
                    value={settings.renderResolution}
                    onChange={(e) =>
                      updateField(
                        "renderResolution",
                        e.target.value as RenderResolutionMode
                      )
                    }
                    className="w-full rounded-lg border border-border bg-surface px-2 py-1 text-xs"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="ultra">Ultra</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-medium text-ink-secondary">
                    Frame Rate Limit
                  </label>
                  <select
                    value={settings.fpsLimit}
                    onChange={(e) =>
                      updateField("fpsLimit", Number(e.target.value) as 30 | 60 | 120)
                    }
                    className="w-full rounded-lg border border-border bg-surface px-2 py-1 text-xs"
                  >
                    <option value={30}>30 FPS</option>
                    <option value={60}>60 FPS</option>
                    <option value={120}>120 FPS</option>
                  </select>
                </div>
              </div>
              <SliderRow
                label="Cell Density"
                tooltip="Active cellular count multiplier"
                value={settings.cellDensity}
                min={0.3}
                max={2.0}
                step={0.05}
                unit="x"
                defaultValue={DEFAULT_VISUAL_SETTINGS.cellDensity}
                onChange={(v) => updateField("cellDensity", v)}
              />
              <SliderRow
                label="Flow Speed"
                tooltip="Bloodstream velocity multiplier"
                value={settings.animationSpeed}
                min={0.1}
                max={2.5}
                step={0.05}
                unit="x"
                defaultValue={DEFAULT_VISUAL_SETTINGS.animationSpeed}
                onChange={(v) => updateField("animationSpeed", v)}
              />
              <SliderRow
                label="Molecular Density"
                tooltip="Plasma proteins, electrolytes & solutes count"
                value={settings.particleDensity}
                min={0.3}
                max={1.8}
                step={0.05}
                unit="x"
                defaultValue={DEFAULT_VISUAL_SETTINGS.particleDensity}
                onChange={(v) => updateField("particleDensity", v)}
              />
              <SliderRow
                label="Cell Scale"
                tooltip="Relative cellular diameter"
                value={settings.scale}
                min={0.7}
                max={1.4}
                step={0.05}
                unit="x"
                defaultValue={DEFAULT_VISUAL_SETTINGS.scale}
                onChange={(v) => updateField("scale", v)}
              />
              <SliderRow
                label="Motion Turbulence"
                tooltip="Lateral hemodynamic wave amplitude"
                value={settings.motionIntensity}
                min={0.2}
                max={1.8}
                step={0.05}
                unit="x"
                defaultValue={DEFAULT_VISUAL_SETTINGS.motionIntensity}
                onChange={(v) => updateField("motionIntensity", v)}
              />
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-2 border-t border-border bg-surface-muted/40 px-4 py-2.5">
        <button
          type="button"
          onClick={onResetAll}
          className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-ink-secondary hover:bg-surface-hover"
        >
          <RotateCcw className="h-3.5 w-3.5" /> Reset All
        </button>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:bg-surface-hover"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onApplyClose}
            className="inline-flex items-center gap-1 rounded-lg bg-[#244B43] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1A3832]"
          >
            <Eye className="h-3.5 w-3.5" /> Apply
          </button>
        </div>
      </div>
    </div>
  );
}
