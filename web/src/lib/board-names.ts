/** Names people use that the board files don't have. A board's title, slug and roster headings are already names.
 * Site search (lib/pages.ts) and the search box on /boards both read this. */
export const BOARD_NAMES: Record<string, string[]> = {
  "select-board": ["Board of Selectmen", "Selectmen", "Selectboard"],
  "cipc": ["Capital Planning Committee", "Capital Committee"],
  "zba": ["Zoning Board"],
  "conservation": ["ConCom"],
  "community-preservation-committee": ["CPC", "Community Preservation Act"],
  "council-on-aging": ["COA"],
  "board-of-health": ["BOH", "Health Department"],
  "economic-development-committee": ["EDC"],
  "affordable-housing-trust": ["Housing Trust"],
  "school-committee": ["SSC", "K-8 School Committee"],
  "regional-school-committee": ["RSC", "School Committee", "Regional School Committee", "Algonquin School Committee"],
  "esbc": ["School Building Committee", "Neary Building Committee"],
  "metrowest-regional-transit-authority": ["MWRTA"],
  "library-board-of-trustees": ["Library Trustees"],
  "open-space-preservation-commission": ["OSPC"],
  "golf-course-committee": ["Golf Committee"],
  "tricentennial-committee": ["300th anniversary"],
};
