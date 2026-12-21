export const accCars = {
  GT3: [
    'Aston Martin V12 Vantage GT3',
    'Aston Martin V8 Vantage GT3',
    'Audi R8 LMS GT3',
    'Audi R8 LMS GT3 Evo',
    'Audi R8 LMS GT3 Evo II',
    'Bentley Continental GT3 2015',
    'Bentley Continental GT3 2018',
    'BMW M4 GT3',
    'BMW M6 GT3',
    'Emil Frey Jaguar GT3',
    'Ferrari 296 GT3',
    'Ferrari 488 GT3',
    'Ferrari 488 GT3 Evo',
    'Ford Mustang GT3',
    'Honda NSX GT3',
    'Honda NSX GT3 Evo',
    'Lamborghini Huracan GT3',
    'Lamborghini Huracan GT3 Evo',
    'Lamborghini Huracan GT3 EVO2',
    'Lexus RC F GT3',
    'McLaren 650S GT3',
    'McLaren 720S GT3',
    'McLaren 720S GT3 Evo',
    'Mercedes-AMG GT3',
    'Mercedes-AMG GT3 Evo',
    'Nissan GT-R Nismo GT3 2015',
    'Nissan GT-R Nismo GT3 2018',
    'Porsche 991 GT3 R',
    'Porsche 991 II GT3 R',
    'Porsche 992 GT3 R',
    'Reiter Engineering R-EX GT3',
  ],

  GT4: [
    'Alpine A110 GT4',
    'Aston Martin V8 Vantage GT4',
    'Audi R8 LMS GT4',
    'BMW M4 GT4',
    'Chevrolet Camaro GT4.R',
    'Ginetta G55 GT4',
    'KTM X-Bow GT4',
    'Maserati GranTurismo MC GT4',
    'McLaren 570S GT4',
    'Mercedes-AMG GT4',
    'Porsche 718 Cayman GT4',
  ],

  GT2: [
    'Audi R8 LMS GT2',
    'KTM X-Bow GT2',
    'Maserati MC20 GT2',
    'Mercedes-AMG GT2',
    'Porsche 911 GT2 RS CS Evo',
    'Porsche 935 GT2',
  ],

  Cup: [
    'Ferrari 488 Challenge Evo',
    'Lamborghini Huracan Super Trofeo',
    'Lamborghini Huracan Super Trofeo EVO2',
    'Porsche 991 II GT3 Cup',
    'Porsche 992 GT3 Cup',
  ],

  TCX: [
    'BMW M2 CS Racing',
  ],
}

export const accTracks = [
  'Barcelona',
  'Brands Hatch',
  'COTA',
  'Donington Park',
  'Hungaroring',
  'Imola',
  'Indianapolis',
  'Kyalami',
  'Laguna Seca',
  'Misano',
  'Monza',
  'Mount Panorama',
  'Nürburgring GP',
  'Nürburgring 24H',
  'Oulton Park',
  'Paul Ricard',
  'Red Bull Ring',
  'Silverstone',
  'Snetterton',
  'Spa-Francorchamps',
  'Suzuka',
  'Valencia',
  'Watkins Glen',
  'Zandvoort',
  'Zolder',
]

export const accData = {
  classes: Object.keys(accCars),
  cars: Object.values(accCars).flat(),
  carsByClass: accCars,
  tracks: accTracks,
}

export const games = {
  'Assetto Corsa Competizione': accData,

  'Gran Turismo 7': {
    classes: [
      'Gr.1',
      'Gr.2',
      'Gr.3',
      'Gr.4',
      'Gr.B',
      'Road Car',
      'Other',
    ],

    cars: [
      'Porsche 911 RSR',
      'Toyota GR Supra Racing Concept',
      'Mazda RX-VISION GT3 Concept',
      'Nissan GT-R NISMO GT3',
      'Ferrari 458 Italia GT3',
      'BMW M6 GT3',
      'Mercedes-AMG GT3',
    ],

    tracks: [
      'Brands Hatch GP',
      'Daytona Road Course',
      'Deep Forest Raceway',
      'Dragon Trail Seaside',
      'Fuji Speedway',
      'High Speed Ring',
      'Laguna Seca',
      'Le Mans',
      'Monza',
      'Mount Panorama',
      'Nürburgring GP',
      'Nürburgring Nordschleife',
      'Red Bull Ring',
      'Spa-Francorchamps',
      'Suzuka',
      'Trial Mountain',
      'Grand Valley Highway 1',
      'Watkins Glen',
    ],
  },

  'Le Mans Ultimate': {
    classes: [
      'Hypercar',
      'LMP2',
      'LMGT3',
      'GTE',
    ],

    cars: [
      'Ferrari 499P',
      'Toyota GR010 Hybrid',
      'Porsche 963',
      'Cadillac V-Series.R',
      'BMW M Hybrid V8',
      'Peugeot 9X8',
      'Alpine A424',
      'Oreca 07',
      'Ford Mustang LMGT3',
      'Ferrari 296 LMGT3',
      'BMW M4 LMGT3',
      'Porsche 911 GT3 R',
      'McLaren 720S LMGT3 Evo',
      'Corvette Z06 LMGT3.R',
    ],

    tracks: [
      'Le Mans',
      'Spa-Francorchamps',
      'Monza',
      'Sebring',
      'Portimao',
      'Bahrain',
      'Fuji',
      'Imola',
      'COTA',
      'Lusail',
      'Interlagos',
    ],
  },

  iRacing: {
    classes: [
      'GT3',
      'GT4',
      'GTP',
      'LMP2',
      'LMP3',
      'TCR',
      'Formula',
      'Oval',
      'Prototype',
      'Other',
    ],

    cars: [
      'BMW M4 GT3',
      'Ferrari 296 GT3',
      'Ford Mustang GT3',
      'Porsche 911 GT3 R',
      'Mercedes-AMG GT3',
      'McLaren 720S GT3 Evo',
      'Mazda MX-5 Cup',
      'Toyota GR86',
      'Dallara P217',
      'Porsche 963 GTP',
      'Cadillac V-Series.R GTP',
      'BMW M Hybrid V8',
    ],

    tracks: [
      'Daytona Road Course',
      'Sebring',
      'Silverstone GP',
      'Spa-Francorchamps',
      'Monza',
      'Mount Panorama',
      'Watkins Glen',
      'Road America',
      'Road Atlanta',
      'Laguna Seca',
      'Nürburgring GP',
      'Nordschleife',
      'Brands Hatch GP',
      'Suzuka',
      'Imola',
      'Indianapolis Road Course',
    ],
  },
}

export function getCars(game, carClass) {
  const data = games[game]

  if (!data) return []

  const cars = data.carsByClass
    ? data.carsByClass[carClass] || []
    : data.cars

  return [...cars].sort((a, b) => a.localeCompare(b))
}

export function getTracks(game) {
  return [...(games[game]?.tracks || [])]
    .sort((a, b) => a.localeCompare(b))
}
