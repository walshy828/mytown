import { DATA_FILES, type DataFile, readData } from "@/lib/tax-why";

/** The raw data behind /budget/why, as downloads. Only the listed files. */
export async function GET(_req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  if (!(DATA_FILES as readonly string[]).includes(file)) return new Response("Not found", { status: 404 });
  return new Response(readData(file as DataFile), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${file}"` },
  });
}
