// Simulation settings › Mesh, mode "Manual lines": the x, y and z grid lines typed by hand (numbers or
// parameter expressions, in the design's length unit), filled with uniform spacing, or taken from the
// current automatic preview mesh. The build (python/fairbeam/design.py) uses the lines as they are:
// they must be strictly increasing, enclose the geometry, and every port end must lie on a line.
import { createSignal, For, Show } from "solid-js";
import { draft, edit, fieldId, issues, names } from "./store";
import { draftPreview, meshFreshness } from "../runner/store";
import { tryEvaluate } from "./expr";
import { checkTitle } from "./checkText";
import type { Axis, Expr } from "./types";
import { fmt, t } from "../i18n";

const AXES = ["x", "y", "z"] as const satisfies readonly Axis[];
/** the most lines one uniform fill makes on an axis (a typo in the step must not freeze the dialog) */
export const MANUAL_FILL_MAX = 5000;

const isNumber = (s: string) => /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s);
/** "1, 2.5; w/2 \n 10" -> [1, 2.5, "w/2", 10]: commas, semicolons and new lines separate */
export const parseLines = (text: string): Expr[] =>
  text.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean).map(s => (isNumber(s) ? Number(s) : s));
export const formatLines = (lines: readonly Expr[] | undefined) => (lines ?? []).map(String).join(", ");
/** a rounded line value: the preview mesh carries 1e-4 mm, a fill is rounded to 1e-6 mm */
const round = (v: number, digits = 6) => Number(v.toFixed(digits));

/** `from` to `to` in steps of about `step` (the step is shrunk so both ends are lines). */
export function uniformLines(from: number, to: number, step: number): number[] | null {
  if (![from, to, step].every(Number.isFinite) || step <= 0 || to <= from) return null;
  const n = Math.max(1, Math.ceil((to - from) / step - 1e-9));
  if (n + 1 > MANUAL_FILL_MAX) return null;
  return Array.from({ length: n + 1 }, (_, i) => round(from + ((to - from) * i) / n));
}

/** Merge numbers into a line list; expressions are kept, the list is sorted by value. */
export function mergeLines(current: readonly Expr[], added: readonly number[], values: Record<string, number>): Expr[] {
  const all = [...current, ...added].map(line => ({ line, value: tryEvaluate(line, values).value ?? NaN }));
  all.sort((a, b) => a.value - b.value);
  const out: typeof all = [];
  for (const item of all) {
    const last = out.at(-1);
    if (last && Number.isFinite(item.value) && Math.abs(item.value - last.value) <= 1e-6) {
      if (typeof last.line === "number" && typeof item.line !== "number") out[out.length - 1] = item; // keep the expression
      continue;
    }
    out.push(item);
  }
  return out.map(item => item.line);
}

function AxisEditor(props: { axis: Axis }) {
  const path = `mesh.lines.${props.axis}`;
  const lines = () => draft.mesh.lines?.[props.axis] ?? [];
  const values = () => lines().map(line => tryEvaluate(line, names().names).value);
  const stats = () => {
    const v = values();
    if (v.length < 2 || v.some(x => x === undefined)) return null;
    const nums = v as number[];
    const widths = nums.slice(1).map((x, i) => x - nums[i]);
    return { from: nums[0], to: nums.at(-1)!, min: Math.min(...widths), max: Math.max(...widths) };
  };
  const [from, setFrom] = createSignal("");
  const [to, setTo] = createSignal("");
  const [step, setStep] = createSignal("");
  const [fillError, setFillError] = createSignal("");
  const set = (next: Expr[]) => edit(d => {
    d.mesh.lines ??= { x: [], y: [], z: [] };
    d.mesh.lines[props.axis] = next;
  }, `manual-lines-${props.axis}`);
  const fill = (replace: boolean) => {
    const n = names().names;
    const a = tryEvaluate(from() || stats()?.from, n).value, b = tryEvaluate(to() || stats()?.to, n).value, h = tryEvaluate(step(), n).value;
    const made = a !== undefined && b !== undefined && h !== undefined ? uniformLines(a, b, h) : null;
    if (!made) { setFillError(t("sim.mesh.manual.fillInvalid", { max: MANUAL_FILL_MAX })); return; }
    setFillError("");
    set(replace ? made : mergeLines(lines(), made, n));
  };
  return (
    <fieldset class="ss-field-plane" data-manual-mesh-axis={props.axis}>
      <legend>{t("sim.mesh.manual.axis", { axis: props.axis })}</legend>
      <label class="dz-field">
        <span class="dz-label">{t("sim.mesh.manual.lines")} <span class="dz-unit">mm</span></span>
        <textarea id={fieldId(path)} class="rp-input dz-input mono" rows={3} spellcheck={false}
          aria-invalid={issues()[path]?.severity === "error"}
          aria-describedby={issues()[path] ? `${fieldId(path)}-message` : undefined}
          value={formatLines(lines())}
          onChange={event => set(parseLines(event.currentTarget.value))} />
        <span class="dz-value">
          {t("sim.mesh.lineCount", { n: lines().length })}
          <Show when={stats()}>{s => <> · {t("sim.mesh.manual.span", {
            from: fmt.fixed(s().from, 3), to: fmt.fixed(s().to, 3), min: fmt.fixed(s().min, 4), max: fmt.fixed(s().max, 4) })}</>}</Show>
        </span>
        <Show when={issues()[path]}>{issue => <span id={`${fieldId(path)}-message`} class="dz-value dz-bad">{checkTitle(issue())}</span>}</Show>
      </label>
      <div class="cluster-sm">
        <input class="rp-input dz-input mono" size={7} aria-label={t("sim.mesh.manual.from")} placeholder={t("sim.mesh.manual.from")}
          value={from()} onInput={e => setFrom(e.currentTarget.value.trim())} />
        <input class="rp-input dz-input mono" size={7} aria-label={t("sim.mesh.manual.to")} placeholder={t("sim.mesh.manual.to")}
          value={to()} onInput={e => setTo(e.currentTarget.value.trim())} />
        <input class="rp-input dz-input mono" size={7} aria-label={t("sim.mesh.manual.step")} placeholder={t("sim.mesh.manual.step")}
          value={step()} onInput={e => setStep(e.currentTarget.value.trim())} />
        <button class="btn btn-ghost btn-sm" type="button" title={t("sim.mesh.manual.replaceTitle")} onClick={() => fill(true)}>{t("sim.mesh.manual.replace")}</button>
        <button class="btn btn-ghost btn-sm" type="button" title={t("sim.mesh.manual.addTitle")} onClick={() => fill(false)}>{t("sim.mesh.manual.add")}</button>
      </div>
      <Show when={fillError()}><span class="dz-value dz-bad" role="alert">{fillError()}</span></Show>
    </fieldset>
  );
}

/** The lines of the current automatic preview, or null when there is none (or it is out of date). */
export function previewLines(): Record<Axis, number[]> | null {
  const mesh = meshFreshness() === "current" ? draftPreview()?.mesh : null;
  if (!mesh || AXES.some(a => !Array.isArray(mesh[a]) || mesh[a].length < 2)) return null;
  return { x: mesh.x.map(v => round(v)), y: mesh.y.map(v => round(v)), z: mesh.z.map(v => round(v)) };
}

export default function ManualMeshEditor(props: { onSwitchAuto: () => void }) {
  const fromPreview = () => {
    const lines = previewLines();
    if (lines) edit(d => { d.mesh.lines = lines; }, "manual-lines-preview");
  };
  return (
    <div class="stack" data-manual-mesh-editor>
      <p class="note">{t("sim.mesh.manual.note")}</p>
      <For each={AXES}>{axis => <AxisEditor axis={axis} />}</For>
      <div class="cluster-sm">
        <button class="btn btn-ghost btn-sm" type="button" disabled={!previewLines()}
          title={previewLines() ? t("sim.mesh.manual.fromPreviewTitle") : t("sim.mesh.manual.noPreview")}
          onClick={fromPreview}>{t("sim.mesh.manual.fromPreview")}</button>
        <button class="btn btn-ghost btn-sm" type="button" onClick={() => props.onSwitchAuto()}>{t("sim.mesh.switchAuto")}</button>
      </div>
    </div>
  );
}
