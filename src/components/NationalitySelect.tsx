import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";
import { CountryFlag } from "@/components/CountryFlag";

export type NationalityOption = {
  /** Valor que se guarda/filtra: la etiqueta Nation exacta de la base. */
  value: string;
  /** Texto visible; por defecto, el propio valor. */
  label?: string;
  /** País del que pintar la bandera; por defecto, la etiqueta/valor. */
  flagCountry?: string;
};

interface NationalitySelectProps {
  value: string;
  onChange: (value: string) => void;
  /** Naciones disponibles (strings Nation u opciones con etiqueta distinta). */
  options: Array<string | NationalityOption>;
  /**
   * Texto de la opción vacía ("Cualquier nacionalidad", "Cualquiera",
   * "Todas"...). Con `null` no hay opción vacía y se usa `placeholder`.
   */
  allLabel?: string | null;
  placeholder?: string;
  ariaLabel?: string;
  searchPlaceholder?: string;
  className?: string;
  disabled?: boolean;
}

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLocaleLowerCase("es")
    .trim();
}

/**
 * Selector de nacionalidad/país con bandera: botón + desplegable con
 * CountryFlag y nombre por opción, buscador cuando la lista es larga,
 * cierre con click fuera y Escape, y navegación con flechas/Enter.
 * El valor es siempre el string Nation original ("" = sin filtro).
 */
export function NationalitySelect({
  value,
  onChange,
  options,
  allLabel = "Cualquier nacionalidad",
  placeholder = "Seleccionar nacionalidad",
  ariaLabel = "Nacionalidad",
  searchPlaceholder = "Buscar nacionalidad…",
  className = "",
  disabled = false,
}: NationalitySelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // El panel va en portal con posición fija: las tarjetas con
  // backdrop-filter crean stacking contexts que taparían un absolute.
  const [panelPos, setPanelPos] = useState<{
    left: number;
    width: number;
    top?: number;
    bottom?: number;
  } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const normalized = useMemo<NationalityOption[]>(
    () =>
      options.map((option) =>
        typeof option === "string" ? { value: option, label: option } : option,
      ),
    [options],
  );

  const allOptions = useMemo<NationalityOption[]>(
    () =>
      allLabel === null
        ? normalized
        : [{ value: "", label: allLabel }, ...normalized],
    [allLabel, normalized],
  );

  const selected = normalized.find((option) => option.value === value);
  const showSearch = normalized.length > 12;

  const visible = useMemo(() => {
    const q = normalize(query);
    if (!q) return allOptions;
    return allOptions.filter(
      (option) =>
        option.value === "" ||
        normalize(option.label ?? option.value).includes(q) ||
        normalize(option.value).includes(q),
    );
  }, [allOptions, query]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        rootRef.current &&
        !rootRef.current.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onScrollOrResize = (event: Event) => {
      // Scroll dentro de la lista no cierra; el de la página sí (la
      // posición fija quedaría descolgada del botón).
      if (panelRef.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [open]);

  useEffect(() => {
    if (open && showSearch) searchRef.current?.focus();
  }, [open, showSearch]);

  const openList = () => {
    if (disabled) return;
    setQuery("");
    const index = allOptions.findIndex((option) => option.value === value);
    setHighlight(index >= 0 ? index : 0);
    const rect = buttonRef.current?.getBoundingClientRect();
    if (rect) {
      const spaceBelow = window.innerHeight - rect.bottom;
      setPanelPos(
        spaceBelow < 340 && rect.top > spaceBelow
          ? { left: rect.left, width: rect.width, bottom: window.innerHeight - rect.top + 4 }
          : { left: rect.left, width: rect.width, top: rect.bottom + 4 },
      );
    }
    setOpen(true);
  };

  const close = (refocus = false) => {
    setOpen(false);
    setQuery("");
    if (refocus) buttonRef.current?.focus();
  };

  const choose = (option: NationalityOption) => {
    onChange(option.value);
    close(true);
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close(true);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setHighlight((h) => Math.min(h + 1, visible.length - 1));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (event.key === "Enter" && open && visible[highlight]) {
      // Solo cuando el foco está en el buscador: en el botón, Enter ya
      // dispara el click que abre/cierra.
      if (document.activeElement === searchRef.current) {
        event.preventDefault();
        choose(visible[highlight]);
      }
    }
  };

  return (
    <div ref={rootRef} className="relative" onKeyDown={onKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => (open ? close() : openList())}
        className={`flex h-[2.4rem] w-full items-center gap-2 rounded-[0.7rem] border border-border bg-black/25 px-3 text-left text-[0.85rem] font-bold outline-none transition hover:border-white/20 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50 ${className}`}
      >
        {selected ? (
          <>
            <CountryFlag
              country={selected.flagCountry ?? selected.label ?? selected.value}
              size="sm"
            />
            <span className="min-w-0 flex-1 truncate">
              {selected.label ?? selected.value}
            </span>
          </>
        ) : (
          <span className="min-w-0 flex-1 truncate">
            {allLabel ?? placeholder}
          </span>
        )}
        <ChevronDown
          aria-hidden="true"
          className={`h-4 w-4 shrink-0 text-muted-foreground transition ${open ? "rotate-180" : ""}`}
        />
      </button>

      {open &&
        panelPos &&
        createPortal(
          <div
            ref={panelRef}
            onKeyDown={onKeyDown}
            style={{
              position: "fixed",
              left: panelPos.left,
              width: panelPos.width,
              top: panelPos.top,
              bottom: panelPos.bottom,
              zIndex: 9999,
            }}
            className="overflow-hidden rounded-xl border border-border bg-card shadow-xl"
          >
          {showSearch && (
            <div className="flex items-center gap-2 border-b border-border/60 px-3 py-2">
              <Search aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <input
                ref={searchRef}
                type="search"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setHighlight(0);
                }}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder.replace("…", "")}
                className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
          )}
          <ul
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            className="max-h-72 overflow-y-auto py-1"
          >
            {visible.map((option, index) => {
              const isSelected = option.value === value;
              return (
                <li
                  key={option.value || "__all__"}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setHighlight(index)}
                  onClick={() => choose(option)}
                  className={`flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm ${
                    index === highlight ? "bg-secondary/60" : ""
                  } ${isSelected ? "font-black text-primary" : ""}`}
                >
                  {option.value ? (
                    <CountryFlag
                      country={option.flagCountry ?? option.label ?? option.value}
                      size="sm"
                    />
                  ) : (
                    <span aria-hidden="true" className="h-4 w-5 shrink-0" />
                  )}
                  <span className="min-w-0 flex-1 truncate">
                    {option.label ?? option.value}
                  </span>
                  {isSelected && <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />}
                </li>
              );
            })}
            {visible.length === 0 && (
              <li className="px-3 py-2 text-sm text-muted-foreground">
                Sin resultados
              </li>
            )}
          </ul>
          </div>,
          document.body,
        )}
    </div>
  );
}
