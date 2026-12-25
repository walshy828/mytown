/** The town's streets and outline, under the shapes of every map (assets, parks, development), and the main roads' names over them. */
import type { TownBase } from "@/lib/assets-shared";

export function TownStreets({ map }: { map: TownBase }) {
  return (
    <>
      <path d={map.streets} fill="none" stroke="#e7e5e4" strokeWidth={2} />
      {map.roads.map((r, i) => <path key={i} d={r.d} fill="none" stroke="#c4bfb9" strokeWidth={r.name === "Massachusetts Turnpike" ? 6 : 4} strokeLinejoin="round" />)}
      <path d={map.boundary} fill="none" stroke="#78716c" strokeWidth={2.5} strokeDasharray="10 7" />
    </>
  );
}

export function RoadNames({ map }: { map: TownBase }) {
  return map.roads.filter((r) => r.name).map((r) => (
    <text key={r.name} x={r.x} y={r.y - 8} textAnchor="middle" fontSize={21} fill="#57534e" stroke="#ffffff" strokeWidth={5} paintOrder="stroke" className="pointer-events-none max-sm:hidden">
      {r.name === "Massachusetts Turnpike" ? "Mass Pike" : r.name.replace("Road", "Rd").replace("Street", "St")}
    </text>
  ));
}
