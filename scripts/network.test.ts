import { describe, expect, it } from 'vitest';
import {
  BuildError,
  buildNetwork,
  deltaEncode,
  deriveHeadsign,
  parseStopName,
  shortStopNames,
  simplify,
  titleCase,
  tripMedians,
  tripMinutes,
  type ApiRoute,
  type FeedMeta,
} from './network';

// Real upstream names from the mapamtu download of 2026-12-05 → [short, bairro].
const REAL_NAMES: [string, string | null, string | null][] = [
  [
    'Avenida Castelo Branco 560 Centro Sul Várzea Grande - Mato Grosso 78110 Brasil',
    'Av. Castelo Branco, 560',
    'Centro Sul',
  ],
  ['5536 - Marechal Deodoro - Consil Cuiabá - MT 78048-000 Brasil', 'Mal. Deodoro', 'Consil'],
  [
    'Av. Sen Filinto MulleR. 940 - Centro Norte Várzea Grande - MT',
    'Av. Sen. Filinto Muller, 940',
    'Centro Norte',
  ],
  [
    'Av. João Ponce de Arruda 464-510 - Centro Norte Várzea Grande - MT',
    'Av. João Ponce de Arruda, 464',
    'Centro Norte',
  ],
  ['Av. MARECHAL DEODORO N 1334', 'Av. Mal. Deodoro, 1334', null],
  ['Av. PRES MARQUES S/N', 'Av. Pres. Marques', null],
  ['Av. BRASIL', 'Av. Brasil', null],
  ['RUA BAHIA', 'R. Bahia', null],
  ['BR-163 1714-1786 - Pte Nova Várzea Grande - MT', 'BR-163, 1714', 'Pte Nova'],
  [
    'R. Dep Emanuel Pinheiro 86-100 - Cristo Rei Várzea Grande - MT 78118-015',
    'R. Dep. Emanuel Pinheiro, 86',
    'Cristo Rei',
  ],
  [
    'R. Pres. Luis Prado 23 - COHAB Cristo Rei Várzea Grande - MT 78118-270 Brasil',
    'R. Pres. Luis Prado, 23',
    'COHAB Cristo Rei',
  ],
  [
    'Alameda Júlio Muler (Alameda) 1562-1700 - Alameda Várzea Grande - MT',
    'Al. Júlio Muler, 1562',
    'Alameda',
  ],
  [
    'Rua InglaterR. 520 - Santa Rosa Cuiabá - MT 78040-210 Brasil',
    'R. Inglaterra, 520',
    'Santa Rosa',
  ],
  [
    '6920 - Vinte e Um Jd Florianópolis 358-466 - Jardim Florianopolis Cuiabá - MT 78049 Brasil',
    'Vinte e Um Jd Florianópolis, 358',
    'Jardim Florianopolis',
  ],
  [
    'Avenida Isaac Povoas 463a Centro Sul Cuiabá - Mato Grosso 78040 Brasil',
    'Av. Isaac Povoas, 463a',
    'Centro Sul',
  ],
  [
    'R. João LÃ­bano 1-139 - Centro Norte Várzea Grande - MT 78110-338',
    'R. João Líbano, 1',
    'Centro Norte',
  ],
  [
    'Tv da IndependÃncia 2-12 - Alameda Várzea Grande - MT 78115-150',
    'Tv. da Independência, 2',
    'Alameda',
  ],
  [
    'EstR. da Praia Grande 3181-3411 - Parque das Nacoes Várzea Grande - MT',
    'Estr. da Praia Grande, 3181',
    'Parque das Nacoes',
  ],
  ['Unnamed Road Santo Antônio do Leverger - MT 78180-000 Brasil', 'Via sem nome', null],
  ['Rua 13 de Junho 2345 - Porto Cuiabá - MT 78025-000 Brasil', 'R. 13 de Junho, 2345', 'Porto'],
  ['Rua 6 15 - Morada da Serra Cuiabá - MT 78058-632 Brasil', 'R. 6, 15', 'Morada da Serra'],
  ['DIÁRIO DE CUIABÁ', 'Diário de Cuiabá', null],
  ['COLÉGIO DINÂMICO', 'Colégio Dinâmico', null],
  ['ARENA PANTANAL 1', 'Arena Pantanal 1', null],
  ['MT 010 S/N', 'MT-010', null],
  ['Av. TEN CEL DUARTE ( PRAINHA ) N 43', 'Av. Ten. Cel. Duarte, 43', null],
  [
    'Avenida Antonio De Padua 664 Pascoal Ramos Cuiabá - Mato Grosso 78087 Brasil',
    'Av. Antonio de Padua, 664',
    'Pascoal Ramos',
  ],
  [
    'Avenida Doutor Meirelles 923 Cuiabá - Mato Grosso 78092 Brasil',
    'Av. Dr. Meirelles, 923',
    null,
  ],
  [
    'R. Dunga Rodrigues - Parque do Lago Várzea Grande - MT',
    'R. Dunga Rodrigues',
    'Parque do Lago',
  ],
  [
    'R. VeR. Abelardo de Azevedo (Alameda) 16-152 - Construmat Várzea Grande - MT 78115-250',
    'R. Ver. Abelardo de Azevedo, 16',
    'Construmat',
  ],
  [
    'Rua Almirante Barroso 440-570 - Centro Sul Várzea Grande - MT',
    'R. Almirante Barroso, 440',
    'Centro Sul',
  ],
  ['PONTA PORÁ N 374', 'Ponta Porá, 374', null],
  [
    'Rod. Palmiro Paes de Barros 401 - Jardim Nossa Sra. Aparecida Cuiabá - MT 78090-700 Brasil',
    'Rod. Palmiro Paes de Barros, 401',
    'Jardim Nossa Sra. Aparecida',
  ],
  [
    'Rodovia Palmiro Paes de Barros Santo Antônio do Leverger - Mato Grosso Brasil',
    'Rod. Palmiro Paes de Barros',
    null,
  ],
  [
    'Av. dos Florais 321 - Jardim Ubirajara Cuiabá - MT 78049-400 Brasil',
    'Av. dos Florais, 321',
    'Jardim Ubirajara',
  ],
  ['532279468', null, null],
];

describe('parseStopName on real upstream names', () => {
  it.each(REAL_NAMES)('%s', (raw, short, bairro) => {
    expect(parseStopName(raw)).toEqual({ short, bairro });
  });
});

describe('shortStopNames', () => {
  const base = { lat: -15.6, lon: -56.1 };
  it('adds the bairro only where two stops would share a name', () => {
    const { names } = shortStopNames([
      {
        id: 'a',
        name: 'Avenida Brasil 12 - Morada da Serra Cuiabá - MT 78058-478 Brasil',
        ...base,
      },
      { id: 'b', name: 'Av. Brasil 12 - Cristo Rei Várzea Grande - MT', ...base, lat: -15.7 },
      { id: 'c', name: 'Av. Brasil 1850 - Cpa II Cuiabá - MT 78053-540 Brasil', ...base },
    ]);
    expect(names.get('a')).toBe('Av. Brasil, 12 · Morada da Serra');
    expect(names.get('b')).toBe('Av. Brasil, 12 · Cristo Rei');
    expect(names.get('c')).toBe('Av. Brasil, 1850');
  });

  it('falls back to the landmark, then to a named neighbour, then to the id', () => {
    const { names, report } = shortStopNames([
      { id: '1', name: 'Av. BRASIL', code: 'SALÃO LETICIA', ...base },
      { id: '2', name: 'Av. BRASIL', code: 'RELÓGIO MAGNUM', ...base },
      { id: '532279468', name: '532279468', ...base, lat: -15.6005 },
      { id: '532279469', name: '532279469', lat: -15.0, lon: -56.0 },
    ]);
    expect(names.get('1')).toBe('Av. Brasil · Salão Leticia');
    expect(names.get('2')).toBe('Av. Brasil · Relógio Magnum');
    expect(names.get('532279468')).toBe('Ponto próx. Av. Brasil');
    expect(names.get('532279469')).toBe('Ponto 532279469');
    expect(report.unnamed).toBe(2);
  });
});

describe('deriveHeadsign', () => {
  it('keeps a real API headsign, title-casing ALL CAPS', () => {
    expect(deriveHeadsign('Term Cpa 3', 'VIA CPA', 0, 'x')).toBe('Term Cpa 3');
    expect(deriveHeadsign('ESTAÇÃO BISPO', 'SÃO GONÇALO / BEIRA RIO', 1, 'x')).toBe(
      'Estação Bispo',
    );
  });
  it('splits the long name for Ida/Volta (dir 0 → last part, dir 1 → first part)', () => {
    const long = 'RES. JACARANDÁ (VG) x CENTRO (CBÁ) (VIA NOVA ESPERANÇA - ARENA PANTANAL)';
    expect(deriveHeadsign('Ida', long, 0, 'x')).toBe('Centro (CBÁ)');
    expect(deriveHeadsign('Volta', long, 1, 'x')).toBe('Res. Jacarandá (VG)');
    expect(deriveHeadsign('Volta', 'PIRINEU/TERMINAL', 1, 'x')).toBe('Pirineu');
    expect(deriveHeadsign('Ida', 'SÃO SEBASTIÃO / M. TAQUARA (VIA UPA P. RAMOS)', 0, 'x')).toBe(
      'M. Taquara',
    );
    expect(deriveHeadsign('Volta', 'OSMAR CABRAL - BISPO ( VIA AV. ESPIGÃO )', 1, 'x')).toBe(
      'Osmar Cabral',
    );
  });
  it('drops "VIA …" parts and falls back to the last stop', () => {
    expect(
      deriveHeadsign('Ida', 'RODOVIÁRIA / VIA PONTE NOVA (AEROPORTO)', 0, 'Mal. Deodoro'),
    ).toBe('Mal. Deodoro');
    expect(deriveHeadsign('Unico', 'SANTA BARBARA', 2, 'Av. X')).toBe('Av. X');
    expect(deriveHeadsign('', 'SANTA BARBARA', 0, 'Av. X')).toBe('Av. X');
  });
});

describe('encoding helpers', () => {
  it('delta-encodes pairs', () => {
    expect(deltaEncode([10, 20, 13, 18, 13, 25], 2)).toEqual([10, 20, 3, -2, 0, 7]);
  });
  it('simplify keeps endpoints and drops collinear points', () => {
    expect(simplify([0, 0, 50, 0, 100, 0, 100, 100])).toEqual([0, 0, 100, 0, 100, 100]);
    expect(simplify([0, 0, 50, 0])).toEqual([0, 0, 50, 0]);
  });
  it('tripMinutes handles arrivals after midnight', () => {
    expect(tripMinutes({ dir: 0, patternId: 1, dep: '23:50', arr: '00:25', depSecs: 85_800 })).toBe(
      35,
    );
    expect(tripMinutes({ dir: 0, patternId: 1, dep: '05:00', arr: '05:35', depSecs: 18_000 })).toBe(
      35,
    );
  });
  it('titleCase keeps acronyms and particles', () => {
    expect(titleCase('15 DE MAIO / JD. PRIMAVERA')).toBe('15 de Maio / Jd. Primavera');
    expect(titleCase('TERMINAL ANDRÉ MAGGI (VG)')).toBe('Terminal André Maggi (VG)');
  });
});

describe('buildNetwork validation', () => {
  const feed: FeedMeta = {
    publisher: 'x',
    version: '1',
    start: '20261129',
    end: '20270329',
    loadedAt: '',
    bbox: [-57, -16, -55, -15],
  };
  const stop = (id: string, lat: number) => ({ id, name: `Rua A ${id}`, lat, lon: -56.1 });
  const route = (
    i: number,
    over: Partial<ApiRoute['directions'][number]['patterns'][number]> = {},
  ): ApiRoute => ({
    id: String(i),
    short: String(i),
    long: 'A / B',
    directions: [
      {
        dir: 0,
        patterns: [
          {
            id: i,
            dir: 0,
            headsign: 'Ida',
            trips: 1,
            stops: [stop(`s${i}a`, -15.6), stop(`s${i}b`, -15.61)],
            shape: [
              [-15.6, -56.1],
              [-15.61, -56.1],
            ],
            ...over,
          },
        ],
      },
    ],
  });
  const routes = (n: number) => Array.from({ length: n }, (_, i) => route(i + 1));

  it('builds a valid small network', () => {
    const { report } = buildNetwork(routes(100), feed, 'now');
    expect(report.trajetos).toBe(100);
    expect(report.stops).toBe(200);
  });
  it('refuses fewer than 100 routes', () => {
    expect(() => buildNetwork(routes(99), feed, 'now')).toThrow(BuildError);
  });
  it('refuses a pattern without stops or shape', () => {
    expect(() => buildNetwork([...routes(100), route(101, { stops: [] })], feed, 'now')).toThrow(
      /stops/,
    );
    expect(() => buildNetwork([...routes(100), route(101, { shape: [] })], feed, 'now')).toThrow(
      /shape/,
    );
  });
});

describe('tripMedians', () => {
  it('takes the upper median of positive durations per day type, 0 when none, in network order', () => {
    const netT = [[20], [10], [30]];
    const schedT = {
      '10': [[], [50, 40, 0, 45], [], [], [0], [60]],
      '20': [[], [], [], [33, 30], [], []],
    };
    expect(tripMedians(netT, schedT)).toEqual([
      [0, 33, 0],
      [45, 0, 60],
      [0, 0, 0],
    ]);
  });
});
