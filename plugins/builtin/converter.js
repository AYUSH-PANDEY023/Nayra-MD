const UNITS = {
  length: {
    m: 1,
    km: 1e3,
    cm: 1e-2,
    mm: 1e-3,
    um: 1e-6,
    nm: 1e-9,
    mi: 1609.344,
    yd: 0.9144,
    ft: 0.3048,
    in: 0.0254,
    nmi: 1852,
  },
  mass: {
    kg: 1,
    g: 1e-3,
    mg: 1e-6,
    t: 1e3,
    lb: 0.45359237,
    oz: 0.028349523125,
    st: 6.35029318,
  },
  volume: {
    l: 1,
    ml: 1e-3,
    m3: 1e3,
    gal: 3.785411784,
    qt: 0.946352946,
    pt: 0.473176473,
    cup: 0.2365882365,
    floz: 0.0295735295625,
    tbsp: 0.01478676478125,
    tsp: 0.00492892159375,
  },
  area: {
    m2: 1,
    km2: 1e6,
    cm2: 1e-4,
    ha: 1e4,
    acre: 4046.8564224,
    ft2: 0.09290304,
    in2: 0.00064516,
    yd2: 0.83612736,
    mi2: 2589988.110336,
  },
  speed: {
    "m/s": 1,
    "km/h": 1 / 3.6,
    mph: 0.44704,
    kn: 1852 / 3600,
    "ft/s": 0.3048,
  },
  time: {
    s: 1,
    ms: 1e-3,
    min: 60,
    h: 3600,
    d: 86400,
    wk: 604800,
    mo: 2629746,
    yr: 31556952,
  },
  data: {
    b: 1,
    bit: 0.125,
    kb: 1e3,
    mb: 1e6,
    gb: 1e9,
    tb: 1e12,
    kib: 1024,
    mib: 1024 ** 2,
    gib: 1024 ** 3,
    tib: 1024 ** 4,
  },
  energy: {
    j: 1,
    kj: 1e3,
    cal: 4.184,
    kcal: 4184,
    wh: 3600,
    kwh: 3.6e6,
  },
  pressure: {
    pa: 1,
    kpa: 1e3,
    bar: 1e5,
    atm: 101325,
    psi: 6894.757293168,
    mmhg: 133.322387415,
  },
  temperature: { c: 1, f: 1, k: 1 },
};

const ALIASES = {
  meter: "m",
  meters: "m",
  metre: "m",
  metres: "m",
  kilometer: "km",
  kilometers: "km",
  centimeter: "cm",
  centimeters: "cm",
  millimeter: "mm",
  millimeters: "mm",
  mile: "mi",
  miles: "mi",
  yard: "yd",
  yards: "yd",
  foot: "ft",
  feet: "ft",
  inch: "in",
  inches: "in",
  kilogram: "kg",
  kilograms: "kg",
  kgs: "kg",
  gram: "g",
  grams: "g",
  milligram: "mg",
  ton: "t",
  tonne: "t",
  tonnes: "t",
  pound: "lb",
  pounds: "lb",
  lbs: "lb",
  ounce: "oz",
  ounces: "oz",
  stone: "st",
  liter: "l",
  liters: "l",
  litre: "l",
  litres: "l",
  milliliter: "ml",
  gallon: "gal",
  gallons: "gal",
  cups: "cup",
  sqm: "m2",
  sqkm: "km2",
  sqft: "ft2",
  sqin: "in2",
  sqyd: "yd2",
  sqmi: "mi2",
  hectare: "ha",
  hectares: "ha",
  acres: "acre",
  mps: "m/s",
  kmh: "km/h",
  kph: "km/h",
  kmph: "km/h",
  knot: "kn",
  knots: "kn",
  fps: "ft/s",
  sec: "s",
  second: "s",
  seconds: "s",
  minute: "min",
  minutes: "min",
  mins: "min",
  hr: "h",
  hour: "h",
  hours: "h",
  hrs: "h",
  day: "d",
  days: "d",
  week: "wk",
  weeks: "wk",
  month: "mo",
  months: "mo",
  year: "yr",
  years: "yr",
  byte: "b",
  bytes: "b",
  bits: "bit",
  joule: "j",
  joules: "j",
  calorie: "cal",
  calories: "cal",
  kilocalorie: "kcal",
  celsius: "c",
  fahrenheit: "f",
  kelvin: "k",
};

const LOOKUP = new Map(
  Object.entries(UNITS).flatMap(([category, units]) =>
    Object.entries(units).map(([unit, factor]) => [
      unit,
      { category, unit, factor },
    ]),
  ),
);

function unitOf(raw) {
  const name = raw
    .toLowerCase()
    .replaceAll("²", "2")
    .replaceAll("³", "3")
    .replace(/^°/, "");
  return LOOKUP.get(ALIASES[name] ?? name);
}

const toKelvin = {
  c: (v) => v + 273.15,
  f: (v) => (v - 32) * (5 / 9) + 273.15,
  k: (v) => v,
};
const fromKelvin = {
  c: (v) => v - 273.15,
  f: (v) => (v - 273.15) * (9 / 5) + 32,
  k: (v) => v,
};

function format(value) {
  if (value !== 0 && (Math.abs(value) >= 1e15 || Math.abs(value) < 1e-6))
    return value.toExponential(6);
  return Number(value.toPrecision(10)).toLocaleString("en-US", {
    maximumFractionDigits: 10,
  });
}

function parseAmount(raw) {
  const value = Number(raw.replaceAll(",", ""));
  return Number.isFinite(value) ? value : null;
}

function parseConversion(text) {
  const match =
    /^(-?[\d.,]+(?:e[-+]?\d+)?)\s*([^\s\d][^\s]*)\s+(?:(?:to|in|into)\s+)?([^\s]+)$/i.exec(
      text.trim(),
    );
  if (!match) return null;
  const amount = parseAmount(match[1]);
  return amount === null ? null : { amount, from: match[2], to: match[3] };
}

function digitsOf(value, base) {
  const digits = "0123456789abcdefghijklmnopqrstuvwxyz".slice(0, base);
  let raw = value.toLowerCase().replaceAll("_", "");
  const negative = raw.startsWith("-");
  if (negative) raw = raw.slice(1);
  if (!raw || [...raw].some((digit) => !digits.includes(digit))) return null;
  let result = 0n;
  for (const digit of raw)
    result = result * BigInt(base) + BigInt(digits.indexOf(digit));
  return negative ? -result : result;
}

const rateCache = new Map();

async function ratesFor(base, signal) {
  const cached = rateCache.get(base);
  if (cached && Date.now() - cached.fetchedAt < 3_600_000) return cached;
  const response = await fetch(`https://open.er-api.com/v6/latest/${base}`, {
    headers: { "User-Agent": "Nayra-MD", Accept: "application/json" },
    signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
  });
  if (!response.ok)
    throw new Error(`Exchange rates returned ${response.status}`);
  const body = await response.json();
  if (body.result !== "success") return null;
  const entry = {
    rates: body.rates,
    updated: body.time_last_update_utc,
    fetchedAt: Date.now(),
  };
  rateCache.set(base, entry);
  return entry;
}

export default {
  name: "converter",
  version: "1.0.0",
  commands: [
    {
      name: "convert",
      aliases: ["conv", "unit", "units"],
      description: "Convert units: length, weight, temperature, data and more",
    },
    {
      name: "currency",
      aliases: ["fx", "cur"],
      description: "Convert money using daily exchange rates",
    },
    {
      name: "base",
      aliases: ["radix"],
      description: "Convert numbers between binary, octal, decimal and hex",
    },
  ],
  async run({ command, args, text, prefix, reply, show, signal, log }) {
    signal.throwIfAborted();
    switch (command) {
      case "convert": {
        const request = parseConversion(text);
        if (!request)
          return reply(
            `Use ${prefix}convert <amount> <from> <to>\nExample: ${prefix}convert 5 km mi\n\n` +
              Object.entries(UNITS)
                .map(
                  ([category, units]) =>
                    `*${category}*: ${Object.keys(units).join(", ")}`,
                )
                .join("\n"),
          );
        const from = unitOf(request.from);
        const to = unitOf(request.to);
        if (!from || !to)
          return reply(
            `Unknown unit: ${!from ? request.from : request.to}. Send ${prefix}convert to see supported units.`,
          );
        if (from.category !== to.category)
          return reply(
            `Cannot convert ${from.category} (${from.unit}) to ${to.category} (${to.unit}).`,
          );
        const result =
          from.category === "temperature"
            ? fromKelvin[to.unit](toKelvin[from.unit](request.amount))
            : (request.amount * from.factor) / to.factor;
        return reply(
          `${format(request.amount)} ${from.unit} = *${format(result)} ${to.unit}*`,
        );
      }
      case "currency": {
        const words = args.filter(
          (word) => !["to", "in", "into"].includes(word.toLowerCase()),
        );
        const amount = words.length === 3 ? parseAmount(words[0]) : 1;
        const [from, to] = words.slice(-2).map((code) => code.toUpperCase());
        if (
          words.length < 2 ||
          words.length > 3 ||
          amount === null ||
          ![from, to].every((code) => /^[A-Z]{3}$/.test(code))
        )
          return reply(
            `Use ${prefix}currency [amount] <from> <to>\nExample: ${prefix}currency 100 usd inr`,
          );
        try {
          const data = await ratesFor(from, signal);
          if (!data) return reply(`Unknown currency: ${from}.`);
          const rate = data.rates[to];
          if (rate === undefined) return reply(`Unknown currency: ${to}.`);
          const updated = new Date(data.updated);
          const words = [
            "💱 *CURRENCY*",
            "",
            `💵 ${format(amount)} ${from} = *${format(amount * rate)} ${to}*`,
            `📈 *Rate:* 1 ${from} = ${format(rate)} ${to}`,
            "",
            `_Updated ${Number.isNaN(updated.getTime()) ? data.updated : `${updated.toISOString().slice(0, 16).replace("T", ", ")} UTC`}_`,
          ].join("\n");
          return show ? show("economy", words) : reply(words);
        } catch (error) {
          signal.throwIfAborted();
          log.warn({ err: error }, "currency_lookup_failed");
          return reply(
            "Exchange rates are unavailable right now. Try again later.",
          );
        }
      }
      case "base": {
        if (!args[0] || args.length > 3)
          return reply(
            `Use ${prefix}base <number> [from-base] [to-base]\nExamples: ${prefix}base 255 · ${prefix}base 0xff · ${prefix}base 777 8 2`,
          );
        let input = args[0];
        let from = args[1] ? Number(args[1]) : 10;
        const prefixed = /^(-?)0([xbo])(.+)$/i.exec(input);
        if (prefixed && !args[1]) {
          from = { x: 16, b: 2, o: 8 }[prefixed[2].toLowerCase()];
          input = prefixed[1] + prefixed[3];
        }
        const to = args[2] ? Number(args[2]) : null;
        if (
          ![from, to ?? 10].every(
            (base) => Number.isInteger(base) && base >= 2 && base <= 36,
          )
        )
          return reply("Bases must be whole numbers from 2 to 36.");
        if (input.length > 256) return reply("That number is too long.");
        const value = digitsOf(input, from);
        if (value === null)
          return reply(`${args[0]} is not a valid base-${from} number.`);
        if (to) return reply(`*Base ${to}:* ${value.toString(to)}`);
        return reply(
          [
            `*Decimal:* ${value.toString(10)}`,
            `*Hex:* ${value.toString(16)}`,
            `*Octal:* ${value.toString(8)}`,
            `*Binary:* ${value.toString(2)}`,
          ].join("\n"),
        );
      }
    }
  },
};
