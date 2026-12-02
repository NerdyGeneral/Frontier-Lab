/**
 * Release 1.5: research entries appended to CONTENT.research. Shape: ResearchDefinition
 * (src/contracts/types.ts:153). When release 1.5's eras 4-6 framework exists (design doc
 * section 10, not part of this spec), these entries are assigned to eras: SUP/EXT/FRT/EQ
 * and PLN1-PLN5 to era 4, PLN6-PLN7 and MEGA1-MEGA2 to era 5, PLN8 and MEGA3-MEGA4 to era 6.
 *
 * Source: new ids; Standalone gates mapped: pc-campus2 -> PLN1, pc-grid2/pc-network2/
 * pc-resilience2 -> PLN2, pc-grid3 -> PLN3, pc-lab3 -> PLN4, pc-robot3 -> PLN5,
 * pc-orbit4 -> PLN6, pc-grid5 -> PLN7, pc-orbit6 -> PLN8, pc-mega-grid6 -> MEGA1,
 * pc-mega-lab6 -> MEGA2, pc-mega-orbit7 -> MEGA3, pc-mega-solar7 -> MEGA4
 * (planetary-content.js lines 31-48). Fees Original-native.
 */
import type { ResearchDefinition } from '../../contracts/types';
const U = 1_000_000_000;

export const PLANETARY_RESEARCH: readonly ResearchDefinition[] = [
  { id: 'SUP1', name: 'Regional supply markets', requires: ['IND1'], feeCents: 3_000_000, role: 'commercial', staffWeeks: 5, workCUw: 10 * U, implemented: true,
    description: 'Buy construction kits and fabrication substrate in eight regional markets and sign 13-week supplier agreements.' },
  { id: 'EXT1', name: 'Extraction and refining', requires: ['SUP1', 'IND2'], feeCents: 5_000_000, role: 'infrastructure', staffWeeks: 8, workCUw: 20 * U, implemented: true,
    description: 'Commission mines and refineries on finite regional deposits. Unlocks the extraction sandbox and the site operator slot.' },
  { id: 'FRT1', name: 'Interregional freight', requires: ['SUP1'], feeCents: 2_500_000, role: 'commercial', staffWeeks: 4, workCUw: 8 * U, implemented: true,
    description: 'Ship stock between regions on shared carrier lanes. Unlocks the logistics sandbox and the freight router slot.' },
  { id: 'EQ1', name: 'Industrial holdings', requires: ['SUP1', 'R12'], feeCents: 4_000_000, role: 'commercial', staffWeeks: 6, workCUw: 8 * U, implemented: true,
    description: 'Buy and sell 25% blocks of suppliers, contribute capital and set dividend policy where you control more than half.' },
  { id: 'PLN1', name: 'Planetary campuses', requires: ['IND9', 'SUP1'], feeCents: 6_000_000, role: 'infrastructure', staffWeeks: 8, workCUw: 24 * U, implemented: true,
    description: 'Build regional data centers on the world map. Power, cooling and network in each region limit their output.' },
  { id: 'PLN2', name: 'Regional utilities', requires: ['PLN1'], feeCents: 4_000_000, role: 'infrastructure', staffWeeks: 6, workCUw: 16 * U, implemented: true,
    description: 'Build solar and wind fields, cooling plants, network exchanges and intercontinental fiber.' },
  { id: 'PLN3', name: 'Continental interconnectors', requires: ['PLN2'], feeCents: 6_000_000, role: 'infrastructure', staffWeeks: 8, workCUw: 20 * U, implemented: true,
    description: 'Build high-voltage links that move surplus owned generation between regions.' },
  { id: 'PLN4', name: 'Autonomous laboratories', requires: ['PLN1', 'R15'], feeCents: 8_000_000, role: 'research', staffWeeks: 10, workCUw: 30 * U, implemented: true,
    description: 'Laboratories add research and data points after a qualified research sandbox run. Unlocks the research sandbox.' },
  { id: 'PLN5', name: 'Robotic construction', requires: ['PLN1', 'IND7'], feeCents: 8_000_000, role: 'ml', staffWeeks: 10, workCUw: 30 * U, implemented: true,
    description: 'Robotic works add construction capacity. Unlocks the planetary sandbox and the project director slot.' },
  { id: 'PLN6', name: 'Orbital logistics', requires: ['PLN5'], feeCents: 15_000_000, role: 'infrastructure', staffWeeks: 12, workCUw: 40 * U, implemented: true,
    description: 'Build orbital ports and cargo corridors. Unlocks the orbital sandbox.' },
  { id: 'PLN7', name: 'Fusion power', requires: ['PLN3'], feeCents: 20_000_000, role: 'research', staffWeeks: 14, workCUw: 50 * U, implemented: true,
    description: 'Build fusion stations for large steady regional power.' },
  { id: 'PLN8', name: 'Orbital compute', requires: ['PLN6', 'PLN7'], feeCents: 30_000_000, role: 'hardware', staffWeeks: 16, workCUw: 60 * U, implemented: true,
    description: 'Launch orbital compute arrays with regional cargo.' },
  { id: 'MEGA1', name: 'Continental power backbone', requires: ['PLN3', 'PLN5'], feeCents: 25_000_000, role: 'infrastructure', staffWeeks: 16, workCUw: 60 * U, implemented: true,
    description: 'Megaproject: a regional power, cooling and network backbone for a company in four regions.' },
  { id: 'MEGA2', name: 'World science complex', requires: ['PLN4', 'PLN5'], feeCents: 30_000_000, role: 'research', staffWeeks: 18, workCUw: 70 * U, implemented: true,
    description: 'Megaproject: a shared instrument complex adding research, data and construction.' },
  { id: 'MEGA3', name: 'Orbital logistics ring', requires: ['PLN6', 'MEGA1'], feeCents: 50_000_000, role: 'infrastructure', staffWeeks: 20, workCUw: 90 * U, implemented: true,
    description: 'Megaproject: orbital cargo and network capacity for a company in six regions.' },
  { id: 'MEGA4', name: 'Orbital solar collector', requires: ['PLN8', 'MEGA3'], feeCents: 80_000_000, role: 'hardware', staffWeeks: 24, workCUw: 120 * U, implemented: true,
    description: 'Megaproject: orbital energy and compute for a mature six-region company.' },
];
