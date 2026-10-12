import * as SliderPrimitive from "@radix-ui/react-slider";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import { useState } from "react";
import { clamp } from "@/lib/engine";

export function NumField({
  label,
  value,
  onCommit,
  suffix,
  min,
  max,
  hint,
}: {
  label: string;
  value: number | null;
  onCommit: (n: number) => void;
  suffix?: string;
  min: number;
  max: number;
  hint?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  const shown = text != null ? text : value == null || !Number.isFinite(value) ? "" : clean(value);
  return (
    <label className="block min-w-0 rounded-lg bg-elevated p-3 focus-within:outline focus-within:outline-1 focus-within:outline-line">
      <span className="block text-xs text-muted">{label}</span>
      <span className="mt-1 flex items-baseline gap-2">
        <input
          inputMode="decimal"
          aria-label={label}
          className="w-full min-w-0 bg-transparent font-mono text-base tabular-nums outline-none"
          value={shown}
          placeholder="—"
          onFocus={(e) => {
            setText(value == null || !Number.isFinite(value) ? "" : clean(value));
            e.currentTarget.select();
          }}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => {
            if (text == null) return;
            const n = Number(text.replace(/,/g, "").trim());
            if (Number.isFinite(n)) {
              const next = clamp(n, min, max);
              if (value == null || Math.abs(next - value) > 1e-8) onCommit(next);
            }
            setText(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
        {suffix ? <span className="shrink-0 text-xs text-faint">{suffix}</span> : null}
      </span>
      {hint ? <span className="mt-1 block truncate text-xs text-faint">{hint}</span> : null}
    </label>
  );
}

function clean(n: number): string {
  if (!Number.isFinite(n)) return "";
  if (Math.abs(n) >= 100) return (Math.round(n * 100) / 100).toString();
  return (Math.round(n * 1e6) / 1e6).toString();
}

export function Slider({
  value,
  min,
  max,
  step,
  onChange,
  label,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (n: number) => void;
  label: string;
}) {
  return (
    <SliderPrimitive.Root
      className="relative flex h-11 w-full touch-none items-center"
      min={min}
      max={max}
      step={step}
      value={[value]}
      onValueChange={([next]) => {
        if (next != null) onChange(next);
      }}
      aria-label={label}
    >
      <SliderPrimitive.Track className="relative h-1 grow rounded-full bg-subtle">
        <SliderPrimitive.Range className="absolute h-full rounded-full bg-fg" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb className="block size-5 rounded-full border border-line bg-fg outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" />
    </SliderPrimitive.Root>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={
        "grid rounded-md bg-subtle p-1 " + (options.length > 2 ? "grid-cols-3" : "grid-cols-2")
      }
    >
      {options.map((opt) => {
        const on = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(opt.value)}
            className={
              "h-11 rounded-sm text-sm font-medium " +
              (on ? "bg-elevated text-fg" : "text-muted")
            }
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <label className="flex h-11 items-center justify-between gap-3 rounded-lg bg-elevated px-3">
      <span className="text-sm text-fg">{label}</span>
      <SwitchPrimitive.Root
        checked={checked}
        onCheckedChange={onChange}
        aria-label={label}
        className="relative h-6 w-11 shrink-0 rounded-full bg-subtle outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent data-[state=checked]:bg-fg"
      >
        <SwitchPrimitive.Thumb className="block size-5 translate-x-0.5 rounded-full bg-fg transition-transform duration-150 data-[state=checked]:translate-x-5 data-[state=checked]:bg-bg" />
      </SwitchPrimitive.Root>
    </label>
  );
}

export function TextButton({
  children,
  onClick,
  pressed,
}: {
  children: string;
  onClick: () => void;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={
        "h-11 rounded-full px-3 text-sm font-medium " +
        (pressed ? "bg-fg text-bg" : "bg-subtle text-fg")
      }
    >
      {children}
    </button>
  );
}
