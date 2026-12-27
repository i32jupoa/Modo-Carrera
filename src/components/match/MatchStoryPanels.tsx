import type { ComponentType } from "react";
import {
  AlertTriangle,
  BatteryMedium,
  CheckCircle2,
  ClipboardList,
  Eye,
  Flame,
  HeartPulse,
  Lightbulb,
  Star,
  Swords,
  Trophy,
  Zap,
} from "lucide-react";
import type {
  MatchFinalStory,
  MatchHalftimeStory,
  MatchPreviewStory,
  MatchStoryBlock,
  MatchStoryTone,
} from "@/lib/matchStory";

/**
 * Paneles presentacionales de la historia del partido (previo/descanso/final).
 * Solo reciben la historia ya construida por src/lib/matchStory.ts: no leen
 * store ni calculan nada. Responsive: una columna en móvil, dos desde `sm`,
 * sin anchos fijos ni desborde horizontal (min-w-0 + break-words).
 */

const TONE_CLASSES: Record<MatchStoryTone, string> = {
  positive: "border-primary/30 bg-primary/5",
  warning: "border-destructive/25 bg-destructive/5",
  danger: "border-destructive/40 bg-destructive/10",
  neutral: "border-border/70 bg-background/40",
};

const TONE_ICON_CLASSES: Record<MatchStoryTone, string> = {
  positive: "bg-primary/15 text-primary",
  warning: "bg-destructive/10 text-destructive",
  danger: "bg-destructive/15 text-destructive",
  neutral: "bg-secondary/70 text-primary",
};

const BLOCK_ICONS: Record<string, ComponentType<{ className?: string }>> = {
  "likely-plan": ClipboardList,
  "main-risk": AlertTriangle,
  "player-to-watch": Eye,
  "key-battle": Swords,
  worked: CheckCircle2,
  hurts: HeartPulse,
  energy: BatteryMedium,
  recommendation: Lightbulb,
  "decisive-moment": Zap,
  "best-player": Star,
  "orders-effect": Flame,
};

function StoryBlockCard({ block }: { block: MatchStoryBlock }) {
  const Icon = BLOCK_ICONS[block.id] ?? (block.id.startsWith("key-") ? Trophy : ClipboardList);
  return (
    <article
      className={`min-w-0 rounded-2xl border p-4 ${TONE_CLASSES[block.tone]}`}
      data-story-block={block.id}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span
          className={`shrink-0 rounded-xl p-2.5 ${TONE_ICON_CLASSES[block.tone]}`}
          aria-hidden="true"
        >
          <Icon className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <p className="text-[0.62rem] font-black uppercase tracking-[0.18em] text-muted-foreground">
            {block.label}
          </p>
          <h4 className="mt-0.5 break-words font-black leading-snug">{block.title}</h4>
          <p className="mt-1 break-words text-sm leading-relaxed text-muted-foreground">
            {block.body}
          </p>
        </div>
      </div>
    </article>
  );
}

function StoryShell({
  eyebrow,
  headline,
  subheadline,
  blocks,
  className,
  footer,
}: {
  eyebrow: string;
  headline: string;
  subheadline?: string | null;
  blocks: MatchStoryBlock[];
  className?: string;
  footer?: React.ReactNode;
}) {
  return (
    <section
      aria-label={eyebrow}
      className={`min-w-0 rounded-3xl border border-border/70 bg-card/80 p-4 shadow-sm sm:p-5 ${className ?? ""}`}
    >
      <p className="text-[0.65rem] font-black uppercase tracking-[0.24em] text-primary">
        {eyebrow}
      </p>
      <h3 className="mt-1.5 break-words text-lg font-black leading-tight sm:text-xl">{headline}</h3>
      {subheadline ? (
        <p className="mt-1 break-words text-sm text-muted-foreground">{subheadline}</p>
      ) : null}
      <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
        {blocks.map((block) => (
          <StoryBlockCard key={block.id} block={block} />
        ))}
      </div>
      {footer}
    </section>
  );
}

export function MatchPreviewStoryPanel({
  story,
  className,
}: {
  story: MatchPreviewStory;
  className?: string;
}) {
  return (
    <StoryShell
      eyebrow="Previo"
      headline={story.headline}
      subheadline={story.subheadline}
      blocks={story.blocks}
      className={className}
    />
  );
}

export function MatchHalftimeStoryPanel({
  story,
  className,
  onRecommendation,
}: {
  story: MatchHalftimeStory;
  className?: string;
  /** Si se pasa, la recomendación se ofrece como botón accionable. */
  onRecommendation?: (action: MatchHalftimeStory["recommendation"]["action"]) => void;
}) {
  return (
    <StoryShell
      eyebrow="Descanso"
      headline={story.headline}
      subheadline={story.scoreline}
      blocks={story.blocks}
      className={className}
      footer={
        onRecommendation ? (
          <button
            type="button"
            onClick={() => onRecommendation(story.recommendation.action)}
            className="mt-4 min-h-11 w-full rounded-2xl border border-primary/40 bg-primary/10 px-4 py-2.5 font-black transition hover:bg-primary/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:w-auto"
          >
            {story.recommendation.actionLabel}
          </button>
        ) : null
      }
    />
  );
}

export function MatchFinalStoryPanel({
  story,
  className,
}: {
  story: MatchFinalStory;
  className?: string;
}) {
  return (
    <StoryShell
      eyebrow="Final"
      headline={story.headline}
      subheadline={story.subheadline}
      blocks={story.blocks}
      className={className}
    />
  );
}
