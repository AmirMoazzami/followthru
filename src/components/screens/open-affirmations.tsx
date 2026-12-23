"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { AffirmationCounter, AffirmationEditor, AffirmationList } from "@/components/app/affirmation-parts";
import { PageHeader } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { localTimezone } from "@/lib/client/native";
import { openAffirmations, useOpenAffirmations } from "@/lib/client/open-affirmations";
import { dateKey, useNow } from "@/lib/client/plan";
import type { AffirmationView } from "@/lib/types";

/** The affirmation counter without an account: the same screen, kept in this browser. */
export function OpenAffirmationsScreen() {
  const onDay = useOpenAffirmations();
  if (onDay) return <Mine onDay={onDay} />;
  return (
    <div className="space-y-6">
      <PageHeader title="Affirmations" subtitle="Say it. Tap. Watch it grow." />
      <Skeleton className="h-96 w-full rounded-3xl" />
    </div>
  );
}

function Mine({ onDay }: { onDay: (date: string) => AffirmationView[] }) {
  const affirmations = onDay(dateKey(useNow(), localTimezone()));
  const [picked, setPicked] = useState<string | null>(null);
  const [editing, setEditing] = useState<"new" | "current" | null>(null);
  const current = affirmations.find((a) => a.id === picked) ?? affirmations[0];
  const show = (id: string | null) => {
    setPicked(id);
    setEditing(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Affirmations"
        subtitle="Say it. Tap. Watch it grow."
        action={
          current && editing === null ? (
            <Button size="sm" variant="secondary" onClick={() => setEditing("new")}>
              <Plus /> New
            </Button>
          ) : undefined
        }
      />
      {(editing === "new" || !current) && (
        <AffirmationEditor mic={false} onSave={async (draft) => show(openAffirmations.add(draft))} onCancel={current ? () => setEditing(null) : undefined} />
      )}
      {current && editing === "current" && (
        <AffirmationEditor
          key={current.id}
          mic={false}
          current={current}
          onSave={async (draft) => {
            openAffirmations.edit(current.id, draft);
            show(current.id);
          }}
          onDelete={async () => {
            openAffirmations.remove(current.id);
            show(null);
          }}
          onCancel={() => setEditing(null)}
        />
      )}
      {current && editing === null && (
        <AffirmationCounter affirmation={current} onTap={(delta) => openAffirmations.tap(current.id, delta)} onEdit={() => setEditing("current")} />
      )}
      {affirmations.length > 1 && editing === null && <AffirmationList affirmations={affirmations} currentId={current?.id} onPick={setPicked} />}
    </div>
  );
}
