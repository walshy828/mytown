import { Section } from "@/components/ui";
import { EditorCard } from "@/components/editor-blocks";
import { getCiteTitles, getEditorContentOn } from "@/lib/curation";

/**
 * Editor summaries, notes and slides an editor chose to also show on this page ("Also show on" in a topic's edit
 * mode). Nothing renders when there are none. Each links back to its topic, where it is edited.
 */
export async function EditorPlaced({ place }: { place: "page:schools" | "page:budget" }) {
  const items = await getEditorContentOn(place);
  if (!items.length) return null;
  const titles = await getCiteTitles(items);
  return (
    <Section title="From the editor">
      <div className="space-y-4">
        {items.map((a) => <EditorCard key={a.id} item={a} titles={titles} topicLink />)}
      </div>
    </Section>
  );
}
