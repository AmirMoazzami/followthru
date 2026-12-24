"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { AffirmationCounter, AffirmationEditor, AffirmationList, type AffirmationDraft } from "@/components/app/affirmation-parts";
import { PageHeader } from "@/components/app/bits";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { tapAffirmation, useAffirmations } from "@/lib/client/affirmations";
import { api, errorMessage } from "@/lib/client/api";

export function AffirmationsScreen() {
  const { affirmations, date, error, refresh } = useAffirmations();
  const [picked, setPicked] = useState<string | null>(null);
  const [editing, setEditing] = useState<"new" | "current" | null>(null);
  const current = affirmations?.find((a) => a.id === picked) ?? affirmations?.[0];

  const saved = async (id: string | null) => {
    await refresh();
    setPicked(id);
    setEditing(null);
  };
  const create = async (body: AffirmationDraft) => saved((await api<{ id: string }>("/api/affirmations", { body })).id);
  const change = async (id: string, body: AffirmationDraft) => {
    await api(`/api/affirmations/${id}`, { method: "PATCH", body });
    await saved(id);
  };
  const remove = async (id: string) => {
    await api(`/api/affirmations/${id}`, { method: "DELETE" });
    await saved(null);
  };

  return (
    <div className="space-y-6 lg:mx-auto lg:max-w-2xl">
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
      {!affirmations && !error && <Skeleton className="h-96 w-full rounded-3xl" />}
      {!affirmations && error && (
        <p className="text-sm text-danger">
          {errorMessage(error)}{" "}
          <button type="button" className="underline" onClick={() => void refresh()}>Retry</button>
        </p>
      )}
      {affirmations && (editing === "new" || !current) && <AffirmationEditor onSave={create} onCancel={current ? () => setEditing(null) : undefined} />}
      {current && editing === "current" && (
        <AffirmationEditor
          key={current.id}
          current={current}
          onSave={(draft) => change(current.id, draft)}
          onDelete={() => remove(current.id)}
          onCancel={() => setEditing(null)}
        />
      )}
      {current && editing === null && date && (
        <AffirmationCounter affirmation={current} onTap={(delta) => tapAffirmation(current.id, date, delta)} onEdit={() => setEditing("current")} />
      )}
      {affirmations && affirmations.length > 1 && editing === null && <AffirmationList affirmations={affirmations} currentId={current?.id} onPick={setPicked} />}
    </div>
  );
}
