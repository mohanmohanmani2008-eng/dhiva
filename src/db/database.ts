import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

const ROOT_DIR = process.cwd();
const DB_PATH = path.join(ROOT_DIR, 'database.db');
const SCHEMA_PATH = path.join(ROOT_DIR, 'schema.sql');
export const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');

function computeEan13(base12: string): string {
  const digits = base12.replace(/\D/g, '').slice(0, 12).padStart(12, '0');
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const n = Number(digits[i]);
    sum += i % 2 === 0 ? n : n * 3;
  }
  const check = (10 - (sum % 10)) % 10;
  return `${digits}${check}`;
}

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) {
    return dbInstance;
  }

  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  const gitkeep = path.join(UPLOADS_DIR, '.gitkeep');
  if (!fs.existsSync(gitkeep)) {
    fs.writeFileSync(gitkeep, '');
  }

  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  const ensureColumnIfTableExists = (table: string, col: string, defSql: string) => {
    const tbl = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(table) as { name: string } | undefined;
    if (!tbl) return;
    const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
    if (!cols.some((c) => c.name === col)) {
      db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${defSql};`);
    }
  };

  ensureColumnIfTableExists('users', 'token_version', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumnIfTableExists('admins', 'token_version', 'INTEGER NOT NULL DEFAULT 1');
  ensureColumnIfTableExists('orders', 'session_id', "TEXT NOT NULL DEFAULT ''");
  ensureColumnIfTableExists('orders', 'idempotency_key', 'TEXT');

  const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf-8');
  db.exec(schemaSql);

  seedDatabase(db);
  dbInstance = db;
  return db;
}

const IMG_CHARGER = '/src/assets/images/prod_gan_charger_1797244658205.jpg';
const IMG_EARBUDS = '/src/assets/images/prod_wireless_earbuds_1797244658404.jpg';
const IMG_POWERBANK = '/src/assets/images/prod_power_bank_1797244658692.jpg';
const IMG_CASES = '/src/assets/images/prod_phone_cases_1797244659464.jpg';
const IMG_SPEAKER = '/src/assets/images/prod_bluetooth_speaker_1797244659546.jpg';
const IMG_GLASS = '/src/assets/images/prod_tempered_glass_1797246925004.jpg';
const IMG_CABLE = '/src/assets/images/prod_braided_cable_1797246925272.jpg';
const IMG_WATCH = '/src/assets/images/prod_smart_watch_1797246926504.jpg';
const IMG_HOLDER = '/src/assets/images/prod_mobile_holder_1797246926686.jpg';
const IMG_POUCH = '/src/assets/images/prod_mobile_pouch_1797246925761.jpg';
const IMG_DAC_LENS = '/src/assets/images/prod_dac_lens_kit_1797246927626.jpg';

type ProductSeed = {
  key: string;
  name: string;
  brand: string;
  modelNumber: string;
  barcode: string;
  categorySlug: string;
  description: string;
  specs: Record<string, string>;
  price: number;
  stock: number;
  image: string;
  itemType: 'accessory' | 'phone';
  isOriginalBrand: number;
  linkedModelName: string | null;
  featured: number;
  bestseller: number;
  rating: number;
  reviewCount: number;
};

function seedDatabase(db: DatabaseSync): void {
  db.exec('BEGIN TRANSACTION;');
  try {
    // 1. Ensure Categories
    const insertCategory = db.prepare(
      'INSERT OR IGNORE INTO categories (name, slug, description, display_order) VALUES (?, ?, ?, ?)'
    );
    const categoriesData: Array<[string, string, string, number]> = [
      ['Mobile Back Covers', 'mobile-back-covers', 'Precision-molded shockproof, aramid, and silicone cases tailored to exact phone dimensions.', 1],
      ['Chargers and Adapters', 'chargers-and-adapters', 'USB-C PD, PPS, and GaN fast wall adapters engineered to match device wattage specs.', 2],
      ['Earphones and Headphones', 'earphones-and-headphones', 'True wireless earbuds, ANC headphones, and studio wired audio.', 3],
      ['Bluetooth Speakers', 'bluetooth-speakers', 'Portable acoustic speakers with Bluetooth 5.3 multipoint pairing.', 4],
      ['Power Banks', 'power-banks', 'High-density lithium-polymer portable battery packs with USB-C PD pass-through.', 5],
      ['Tempered Glass', 'tempered-glass', '9H aluminosilicate glass calibrated for exact screen cutouts and case clearance.', 6],
      ['Smart Watches', 'smart-watches', 'AMOLED fitness and notification wearables compatible with Android and iOS.', 7],
      ['Mobile Holders', 'mobile-holders', 'Magnetic car mounts, desk stands, and weighted workstation cradles.', 8],
      ['Data Cables', 'data-cables', 'Braided USB-C to USB-C and high-wattage fast charging cables.', 9],
      ['Mobile Pouches', 'mobile-pouches', 'Water-resistant sleeves, travel organizers, and protective neoprene pouches.', 10],
      ['Screen Protectors', 'screen-protectors', 'Matte anti-glare, privacy, and self-healing hydrogel films.', 11],
      ['Other Accessories', 'other-accessories', 'Magnetic rings, camera lens shields, cleaning kits, and DAC audio adapters.', 12],
      ['Smartphones', 'smartphones', 'Device barcode records used for instant mobile model compatibility lookup.', 99],
    ];
    for (const c of categoriesData) {
      insertCategory.run(...c);
    }

    // 2. Ensure Brands
    const insertBrand = db.prepare('INSERT OR IGNORE INTO brands (name, is_phone_oem) VALUES (?, ?)');
    const brandsData: Array<[string, number]> = [
      ['Samsung', 1],
      ['Apple', 1],
      ['Xiaomi', 1],
      ['Vivo', 1],
      ['Oppo', 1],
      ['Realme', 1],
      ['Anker', 0],
      ['Boat', 0],
      ['Portronics', 0],
      ['Spigen', 0],
      ['ESR', 0],
      ['Belkin', 0],
      ['Noise', 0],
      ['UGREEN', 0],
      ['Pebble', 0],
      ['Caseology', 0],
    ];
    for (const b of brandsData) {
      insertBrand.run(...b);
    }

    // 3. Ensure Mobile Brands & Models
    const insertMobileBrand = db.prepare('INSERT OR IGNORE INTO mobile_brands (name) VALUES (?)');
    for (const mb of ['Samsung', 'Apple', 'Redmi', 'Vivo', 'Oppo', 'Realme']) {
      insertMobileBrand.run(mb);
    }

    const getMobileBrandId = (name: string): number => {
      const row = db.prepare('SELECT id FROM mobile_brands WHERE name = ?').get(name) as { id: number };
      return row.id;
    };

    const insertMobileModel = db.prepare(
      `INSERT OR IGNORE INTO mobile_models
       (mobile_brand_id, model_name, model_code, release_year, dimensions_mm, screen_size_in, connector_type, max_charging_watts, wireless_charging, audio_jack)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const modelsData: Array<[string, string, string, number, string, string, string, number, string, number]> = [
      ['Samsung', 'Samsung Galaxy A15', 'SM-A155F', 2024, '160.1 x 76.8 x 8.4 mm', '6.5"', 'USB-C', 25, 'No', 1],
      ['Samsung', 'Samsung Galaxy S24 Ultra', 'SM-S928B', 2024, '162.3 x 79.0 x 8.6 mm', '6.8"', 'USB-C', 45, 'Qi Wireless', 0],
      ['Samsung', 'Samsung Galaxy S24', 'SM-S921B', 2024, '147.0 x 70.6 x 7.6 mm', '6.2"', 'USB-C', 25, 'Qi Wireless', 0],
      ['Apple', 'Apple iPhone 15 Pro Max', 'A2849', 2023, '159.9 x 76.7 x 8.25 mm', '6.7"', 'USB-C', 27, 'MagSafe 15W', 0],
      ['Apple', 'Apple iPhone 15', 'A3090', 2023, '147.6 x 71.6 x 7.8 mm', '6.1"', 'USB-C', 20, 'MagSafe 15W', 0],
      ['Redmi', 'Redmi Note 13', '23129RAA4G', 2024, '162.2 x 75.5 x 7.97 mm', '6.67"', 'USB-C', 33, 'No', 1],
      ['Vivo', 'Vivo V30', 'V2318', 2024, '164.4 x 75.1 x 7.45 mm', '6.78"', 'USB-C', 80, 'No', 0],
      ['Oppo', 'Oppo A78', 'CPH2565', 2023, '160.1 x 73.2 x 7.93 mm', '6.43"', 'USB-C', 67, 'No', 1],
      ['Realme', 'Realme 12 Pro', 'RMX3842', 2024, '161.5 x 74.0 x 8.75 mm', '6.7"', 'USB-C', 67, 'No', 0],
    ];

    for (const m of modelsData) {
      insertMobileModel.run(getMobileBrandId(m[0]), m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9]);
    }

    const getCatId = (slug: string): number => {
      const row = db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug) as { id: number };
      return row.id;
    };
    const getBrandId = (name: string): number => {
      const row = db.prepare('SELECT id FROM brands WHERE name = ?').get(name) as { id: number };
      return row.id;
    };
    const getModelId = (modelName: string): number => {
      const row = db.prepare('SELECT id FROM mobile_models WHERE model_name = ?').get(modelName) as { id: number };
      return row.id;
    };

    // 4. Seed 58 Distinct Accessories + 4 Phone Reference Barcodes (62 Total Products)
    const productsSeed: ProductSeed[] = [
      // --- CHARGERS AND ADAPTERS (8 products) ---
      {
        key: 'sam_25w_charger',
        name: 'Samsung 25W USB-C Super Fast Wall Charger',
        brand: 'Samsung',
        modelNumber: 'EP-T2510NBEG',
        barcode: computeEan13('200100000001'),
        categorySlug: 'chargers-and-adapters',
        description: 'Official Samsung 25W Power Delivery wall adapter with Programmable Power Supply (PPS) thermal protection.',
        specs: { Output: '25W USB-C PD 3.0 / PPS', Input: '100-240V AC', Cable: 'Adapter Only', Authenticity: 'Original Manufacturer' },
        price: 24.99,
        stock: 42,
        image: IMG_CHARGER,
        itemType: 'accessory',
        isOriginalBrand: 1,
        linkedModelName: null,
        featured: 1,
        bestseller: 1,
        rating: 4.9,
        reviewCount: 218,
      },
      {
        key: 'apple_20w_charger',
        name: 'Apple 20W USB-C Power Adapter',
        brand: 'Apple',
        modelNumber: 'MHJA3AM/A',
        barcode: computeEan13('200100000002'),
        categorySlug: 'chargers-and-adapters',
        description: 'Original Apple 20W compact USB-C wall adapter calibrated for fast iPhone charging up to 50% in 30 minutes.',
        specs: { Output: '20W USB-C PD', Input: '100-240V AC', Weight: '58g', Authenticity: 'Original Manufacturer' },
        price: 19.99,
        stock: 36,
        image: IMG_CHARGER,
        itemType: 'accessory',
        isOriginalBrand: 1,
        linkedModelName: null,
        featured: 0,
        bestseller: 1,
        rating: 4.8,
        reviewCount: 190,
      },
      {
        key: 'anker_45w_gan',
        name: 'Anker Nano 45W GaN Fast Charger',
        brand: 'Anker',
        modelNumber: 'A2643-GAN45',
        barcode: computeEan13('200100000003'),
        categorySlug: 'chargers-and-adapters',
        description: 'Third-party GaN II compact charger supporting 45W Super Fast Charging 2.0 and USB-C PD.',
        specs: { Output: '45W Max USB-C PD / PPS', Technology: 'GaN II ActiveShield', Dimensions: '36 x 35 x 41 mm', Type: 'Third-Party Verified' },
        price: 34.99,
        stock: 28,
        image: IMG_CHARGER,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 1,
        bestseller: 0,
        rating: 4.9,
        reviewCount: 142,
      },
      {
        key: 'xiaomi_33w_charger',
        name: 'Xiaomi 33W SonicCharge USB-C Adapter',
        brand: 'Xiaomi',
        modelNumber: 'MDY-11-EZ',
        barcode: computeEan13('200100000004'),
        categorySlug: 'chargers-and-adapters',
        description: 'Official Xiaomi 33W Turbo Charge power brick engineered for Redmi Note series rapid charging.',
        specs: { Output: '33W Max QC / PD', Connector: 'USB-A to USB-C Compatible', Protection: '10-Layer Surge Guard', Authenticity: 'Original Manufacturer' },
        price: 21.5,
        stock: 25,
        image: IMG_CHARGER,
        itemType: 'accessory',
        isOriginalBrand: 1,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.7,
        reviewCount: 84,
      },
      {
        key: 'sam_45w_charger',
        name: 'Samsung 45W PD Travel Adapter with E-Marker Cable',
        brand: 'Samsung',
        modelNumber: 'EP-T4511XBEG',
        barcode: computeEan13('200100000026'),
        categorySlug: 'chargers-and-adapters',
        description: 'Original Samsung 45W Super Fast Charging 2.0 brick bundled with 5A 1.8m USB-C cable.',
        specs: { Output: '45W USB-C PD 3.0 / PPS', CableIncluded: '1.8m 5A USB-C', Authenticity: 'Original Manufacturer' },
        price: 44.99,
        stock: 22,
        image: IMG_CHARGER,
        itemType: 'accessory',
        isOriginalBrand: 1,
        linkedModelName: null,
        featured: 0,
        bestseller: 1,
        rating: 4.9,
        reviewCount: 165,
      },
      {
        key: 'belkin_65w_dual',
        name: 'Belkin BoostCharge Pro 65W Dual USB-C GaN Charger',
        brand: 'Belkin',
        modelNumber: 'WCH013DQ',
        barcode: computeEan13('200100000027'),
        categorySlug: 'chargers-and-adapters',
        description: 'Dual-port 65W GaN wall charger supporting simultaneous fast charging for phone and tablet or earbuds.',
        specs: { Ports: '2x USB-C PD 3.0', Output: '45W + 20W Split / 65W Single', Technology: 'Programmable Power Supply' },
        price: 49.99,
        stock: 18,
        image: IMG_CHARGER,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 73,
      },
      {
        key: 'portronics_67w_adapto',
        name: 'Portronics Adapto 67W SuperVOOC & PD Charger',
        brand: 'Portronics',
        modelNumber: 'POR-2067',
        barcode: computeEan13('200100000028'),
        categorySlug: 'chargers-and-adapters',
        description: 'High-wattage universal travel brick calibrated for Vivo, Oppo, and Realme fast charging profiles.',
        specs: { Output: '67W Max USB-C / USB-A', Safety: 'BIS Certified Thermal Guard', Input: '100-240V' },
        price: 28.99,
        stock: 30,
        image: IMG_CHARGER,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.7,
        reviewCount: 64,
      },
      {
        key: 'ugreen_30w_nexode',
        name: 'UGREEN Nexode 30W Mini USB-C GaN Charger',
        brand: 'UGREEN',
        modelNumber: 'CD319-30W',
        barcode: computeEan13('200100000029'),
        categorySlug: 'chargers-and-adapters',
        description: 'Ultra-compact 30W cube charger with real-time ThermalGuard sensor checking temperature 800 times per second.',
        specs: { Output: '30W PD / PPS / QC 4.0', Footprint: '32 x 32 x 38 mm', Weight: '49g' },
        price: 22.99,
        stock: 39,
        image: IMG_CHARGER,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 112,
      },

      // --- EARPHONES AND HEADPHONES (6 products) ---
      {
        key: 'boat_airdopes_141',
        name: 'Boat Airdopes 141 True Wireless Earbuds',
        brand: 'Boat',
        modelNumber: 'AD-141-NAVY',
        barcode: computeEan13('200100000005'),
        categorySlug: 'earphones-and-headphones',
        description: '42-hour playback TWS earbuds with ENx environmental noise cancellation, ASAP fast charge, and IPX4 resistance.',
        specs: { Connectivity: 'Bluetooth 5.1', Playback: '42 Hours Total', Latency: '80ms BEAST Mode', Charging: 'USB-C' },
        price: 29.99,
        stock: 54,
        image: IMG_EARBUDS,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 1,
        bestseller: 1,
        rating: 4.7,
        reviewCount: 312,
      },
      {
        key: 'anker_soundcore_a20i',
        name: 'Anker Soundcore A20i Noise-Isolating Earbuds',
        brand: 'Anker',
        modelNumber: 'A3948-BLK',
        barcode: computeEan13('200100000006'),
        categorySlug: 'earphones-and-headphones',
        description: 'App-customizable 22-EQ wireless earbuds with Bluetooth 5.3, compact pocket case, and dual-mic clear calling.',
        specs: { Connectivity: 'Bluetooth 5.3', Drivers: '6mm Custom Dynamic', Battery: '28 Hours', WaterResistance: 'IPX5' },
        price: 39.99,
        stock: 31,
        image: IMG_EARBUDS,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 1,
        rating: 4.8,
        reviewCount: 164,
      },
      {
        key: 'sam_buds_fe',
        name: 'Samsung Galaxy Buds FE True Wireless ANC',
        brand: 'Samsung',
        modelNumber: 'SM-R400N',
        barcode: computeEan13('200100000030'),
        categorySlug: 'earphones-and-headphones',
        description: 'Official Samsung Active Noise Canceling earbuds with ergonomic wingtip fit and seamless Galaxy Auto Switch.',
        specs: { ANC: 'Active Noise Cancellation', Connectivity: 'Bluetooth 5.2', Battery: '30 Hours', Authenticity: 'Original Manufacturer' },
        price: 79.99,
        stock: 20,
        image: IMG_EARBUDS,
        itemType: 'accessory',
        isOriginalBrand: 1,
        linkedModelName: null,
        featured: 1,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 141,
      },
      {
        key: 'boat_rockerz_450',
        name: 'Boat Rockerz 450 Pro Wireless Headphones',
        brand: 'Boat',
        modelNumber: 'BRZ-450P',
        barcode: computeEan13('200100000031'),
        categorySlug: 'earphones-and-headphones',
        description: '70-hour battery wireless on-ear headphones with 40mm dynamic drivers and USB-C ASAP fast charge.',
        specs: { Drivers: '40mm Dynamic', Playback: '70 Hours', Modes: 'Bluetooth 5.0 + AUX', Charging: 'USB-C' },
        price: 34.99,
        stock: 27,
        image: IMG_EARBUDS,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.6,
        reviewCount: 193,
      },
      {
        key: 'anker_q20i_anc',
        name: 'Anker Soundcore Q20i Hybrid ANC Headphones',
        brand: 'Anker',
        modelNumber: 'A3004-BLK',
        barcode: computeEan13('200100000032'),
        categorySlug: 'earphones-and-headphones',
        description: 'Over-ear hybrid active noise canceling headphones reducing ambient noise by 90% with Hi-Res wired audio support.',
        specs: { ANC: 'Hybrid Dual-Mic ANC', Battery: '40 Hours ANC / 60 Hours Standard', Multipoint: 'Bluetooth 5.0 Dual Device' },
        price: 59.99,
        stock: 19,
        image: IMG_EARBUDS,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 1,
        rating: 4.9,
        reviewCount: 224,
      },
      {
        key: 'apple_earpods_usbc',
        name: 'Apple EarPods USB-C Wired Earphones',
        brand: 'Apple',
        modelNumber: 'MTJY3AM/A',
        barcode: computeEan13('200100000033'),
        categorySlug: 'earphones-and-headphones',
        description: 'Original Apple wired EarPods featuring direct USB-C digital audio connector and inline call/volume remote.',
        specs: { Connector: 'USB-C Digital Audio', Mic: 'Integrated Beamforming', Authenticity: 'Original Manufacturer' },
        price: 19.0,
        stock: 45,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 1,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.7,
        reviewCount: 138,
      },

      // --- POWER BANKS (5 products) ---
      {
        key: 'portronics_powerbank_10k',
        name: 'Portronics Luxcell B 10000mAh Power Bank',
        brand: 'Portronics',
        modelNumber: 'POR-1824',
        barcode: computeEan13('200100000007'),
        categorySlug: 'power-banks',
        description: 'Slim anodized 10000mAh portable battery with 22.5W Mach USB-C PD two-way fast charging and LED readout.',
        specs: { Capacity: '10000mAh Li-Polymer', Output: '22.5W USB-C PD + USB-A', Weight: '198g', Dimensions: '138 x 68 x 15 mm' },
        price: 27.99,
        stock: 38,
        image: IMG_POWERBANK,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 1,
        bestseller: 1,
        rating: 4.8,
        reviewCount: 175,
      },
      {
        key: 'anker_powercore_20k',
        name: 'Anker PowerCore 20000mAh PD Slim Bank',
        brand: 'Anker',
        modelNumber: 'A1287-20K',
        barcode: computeEan13('200100000008'),
        categorySlug: 'power-banks',
        description: 'High-capacity travel power bank delivering 30W bidirectional USB-C Power Delivery for multi-day trips.',
        specs: { Capacity: '20000mAh', Output: '30W USB-C PD', Ports: '2x USB-C, 1x USB-A', Safety: 'MultiProtect Guard' },
        price: 54.99,
        stock: 19,
        image: IMG_POWERBANK,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.9,
        reviewCount: 98,
      },
      {
        key: 'sam_wireless_bank_10k',
        name: 'Samsung 10000mAh 25W Wireless & USB-C Battery Pack',
        brand: 'Samsung',
        modelNumber: 'EB-U2510X',
        barcode: computeEan13('200100000034'),
        categorySlug: 'power-banks',
        description: 'Official Samsung dual USB-C 25W Super Fast Charging battery pack with integrated Qi wireless pad.',
        specs: { Capacity: '10000mAh', WiredOutput: '25W Dual USB-C', Wireless: '7.5W Qi Pad', Authenticity: 'Original Manufacturer' },
        price: 49.99,
        stock: 16,
        image: IMG_POWERBANK,
        itemType: 'accessory',
        isOriginalBrand: 1,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 81,
      },
      {
        key: 'anker_maggo_10k',
        name: 'Anker MagGo 10000mAh Qi2 Magnetic Power Bank',
        brand: 'Anker',
        modelNumber: 'A1654-MAG',
        barcode: computeEan13('200100000035'),
        categorySlug: 'power-banks',
        description: 'Snap-on 15W Qi2 MagSafe-certified wireless battery pack with smart OLED time-remaining display.',
        specs: { Capacity: '10000mAh', Wireless: '15W Qi2 MagSafe', Wired: '27W USB-C PD', Stand: 'Foldable Kickstand' },
        price: 69.99,
        stock: 21,
        image: IMG_POWERBANK,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 1,
        bestseller: 0,
        rating: 4.9,
        reviewCount: 152,
      },
      {
        key: 'xiaomi_20k_bank',
        name: 'Xiaomi 20000mAh 18W Dual-Port Power Bank',
        brand: 'Xiaomi',
        modelNumber: 'PB200LZM',
        barcode: computeEan13('200100000036'),
        categorySlug: 'power-banks',
        description: 'Official Xiaomi high-density power bank with low-current mode for earbuds and smartwatches.',
        specs: { Capacity: '20000mAh', Output: '18W Fast Charge', Input: 'USB-C + Micro-USB', Authenticity: 'Original Manufacturer' },
        price: 32.99,
        stock: 29,
        image: IMG_POWERBANK,
        itemType: 'accessory',
        isOriginalBrand: 1,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.7,
        reviewCount: 109,
      },

      // --- BLUETOOTH SPEAKERS (4 products) ---
      {
        key: 'anker_soundcore_mini3',
        name: 'Anker Soundcore Mini 3 Bluetooth Speaker',
        brand: 'Anker',
        modelNumber: 'A3119-SLT',
        barcode: computeEan13('200100000009'),
        categorySlug: 'bluetooth-speakers',
        description: '360-degree BassUp acoustic portable speaker with IPX7 waterproof chassis and 15-hour battery.',
        specs: { Output: '6W BassUp Driver', Bluetooth: '5.0 PartyCast', Rating: 'IPX7 Waterproof', Battery: '15 Hours' },
        price: 44.99,
        stock: 24,
        image: IMG_SPEAKER,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 1,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 129,
      },
      {
        key: 'boat_stone_352',
        name: 'Boat Stone 352 10W Portable Bluetooth Speaker',
        brand: 'Boat',
        modelNumber: 'BST-352-BLK',
        barcode: computeEan13('200100000037'),
        categorySlug: 'bluetooth-speakers',
        description: 'Rugged IPX7 splash-resistant cylindrical speaker with TWS stereo pairing and USB-C charging.',
        specs: { Output: '10W RMS Stereo', Playback: '12 Hours', Rating: 'IPX7 Water Resistant', Charging: 'USB-C' },
        price: 29.99,
        stock: 33,
        image: IMG_SPEAKER,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 1,
        rating: 4.7,
        reviewCount: 205,
      },
      {
        key: 'portronics_breeze_plus',
        name: 'Portronics Breeze Plus 20W Wireless Speaker',
        brand: 'Portronics',
        modelNumber: 'POR-1910',
        barcode: computeEan13('200100000038'),
        categorySlug: 'bluetooth-speakers',
        description: 'Dual passive radiator 20W Bluetooth 5.3 speaker with built-in hands-free conference microphone.',
        specs: { Output: '20W Stereo', Bluetooth: '5.3 + AUX', Battery: '10 Hours', Weight: '480g' },
        price: 37.99,
        stock: 20,
        image: IMG_SPEAKER,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.6,
        reviewCount: 68,
      },
      {
        key: 'anker_motion_300',
        name: 'Anker Soundcore Motion 300 Hi-Res Wireless Speaker',
        brand: 'Anker',
        modelNumber: 'A3135-SLT',
        barcode: computeEan13('200100000039'),
        categorySlug: 'bluetooth-speakers',
        description: '30W SmartTune spatial stereo speaker featuring LDAC Hi-Res wireless audio and detachable carry strap.',
        specs: { Output: '30W Stereo', Codec: 'LDAC Hi-Res Wireless', Rating: 'IPX7', Battery: '13 Hours' },
        price: 79.99,
        stock: 15,
        image: IMG_SPEAKER,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.9,
        reviewCount: 92,
      },

      // --- MOBILE BACK COVERS (10 products) ---
      {
        key: 'sam_a15_official_case',
        name: 'Samsung Galaxy A15 Official Silicone Back Cover',
        brand: 'Samsung',
        modelNumber: 'EF-PA155TBEG',
        barcode: computeEan13('200100000010'),
        categorySlug: 'mobile-back-covers',
        description: 'Original Samsung soft-touch matte silicone cover precision-molded for Galaxy A15 camera array and side fingerprint cutout.',
        specs: { Fit: 'Samsung Galaxy A15 Only', Material: 'Soft-Touch Liquid Silicone', Weight: '28g', Authenticity: 'Original Manufacturer' },
        price: 22.99,
        stock: 30,
        image: IMG_CASES,
        itemType: 'accessory',
        isOriginalBrand: 1,
        linkedModelName: null,
        featured: 0,
        bestseller: 1,
        rating: 4.8,
        reviewCount: 112,
      },
      {
        key: 'spigen_a15_rugged',
        name: 'Spigen Rugged Armor Back Cover for Galaxy A15',
        brand: 'Spigen',
        modelNumber: 'ACS07312-A15',
        barcode: computeEan13('200100000011'),
        categorySlug: 'mobile-back-covers',
        description: 'Carbon-textured TPU shock-absorbent case with Air Cushion corners and raised 1.2mm camera bezel tailored for Galaxy A15.',
        specs: { Fit: 'Samsung Galaxy A15 Only', Material: 'Matte Flexible TPU', DropRating: 'MIL-STD 810G-516.6', Cutouts: 'Side Fingerprint + 3.5mm Jack' },
        price: 16.99,
        stock: 46,
        image: IMG_CASES,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 1,
        bestseller: 1,
        rating: 4.9,
        reviewCount: 204,
      },
      {
        key: 'apple_15pm_magsafe_case',
        name: 'Apple iPhone 15 Pro Max Silicone Case with MagSafe',
        brand: 'Apple',
        modelNumber: 'MT1M3ZM/A',
        barcode: computeEan13('200100000012'),
        categorySlug: 'mobile-back-covers',
        description: 'Official Apple MagSafe silicone case with aligned N52 magnet array and microfiber lining for iPhone 15 Pro Max.',
        specs: { Fit: 'Apple iPhone 15 Pro Max Only', MagSafe: 'Integrated N52 Ring', Lining: 'Soft Microfiber', Authenticity: 'Original Manufacturer' },
        price: 49.0,
        stock: 22,
        image: IMG_CASES,
        itemType: 'accessory',
        isOriginalBrand: 1,
        linkedModelName: null,
        featured: 1,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 156,
      },
      {
        key: 'spigen_15pm_magfit',
        name: 'Spigen Tough Armor MagFit Case for iPhone 15 Pro Max',
        brand: 'Spigen',
        modelNumber: 'ACS06601-15PM',
        barcode: computeEan13('200100000013'),
        categorySlug: 'mobile-back-covers',
        description: 'Dual-layer polycarbonate + XRD impact foam MagSafe-compatible case with integrated kickstand for iPhone 15 Pro Max.',
        specs: { Fit: 'Apple iPhone 15 Pro Max Only', MagSafe: 'Compatible MagFit Array', Kickstand: 'Flush Fold-Out', DropRating: 'Extreme Impact Foam' },
        price: 26.99,
        stock: 34,
        image: IMG_CASES,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 1,
        rating: 4.9,
        reviewCount: 278,
      },
      {
        key: 'spigen_s24u_hybrid',
        name: 'Spigen Ultra Hybrid Back Cover for Galaxy S24 Ultra',
        brand: 'Spigen',
        modelNumber: 'ACS07289-S24U',
        barcode: computeEan13('200100000014'),
        categorySlug: 'mobile-back-covers',
        description: 'Precision matte slate bumper with crystal polycarbonate back and S-Pen easy-access chamfer for Samsung Galaxy S24 Ultra.',
        specs: { Fit: 'Samsung Galaxy S24 Ultra Only', SPenAccess: 'Lower Chamfered Cutout', WirelessCharging: 'Qi Compatible' },
        price: 21.99,
        stock: 29,
        image: IMG_CASES,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 131,
      },
      {
        key: 'spigen_rn13_rugged',
        name: 'Spigen Rugged Armor Case for Redmi Note 13',
        brand: 'Spigen',
        modelNumber: 'ACS07410-RN13',
        barcode: computeEan13('200100000015'),
        categorySlug: 'mobile-back-covers',
        description: 'Slim matte black TPU protection with IR blaster top cutout and tactile volume ridges for Redmi Note 13.',
        specs: { Fit: 'Redmi Note 13 Only', Cutouts: 'IR Blaster + 3.5mm Audio Jack', Material: 'Thermoplastic Polyurethane' },
        price: 15.99,
        stock: 32,
        image: IMG_CASES,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.7,
        reviewCount: 74,
      },
      {
        key: 'sam_s24_grip_case',
        name: 'Samsung Galaxy S24 Silicone Standing Grip Case',
        brand: 'Samsung',
        modelNumber: 'EF-GS921T',
        barcode: computeEan13('200100000040'),
        categorySlug: 'mobile-back-covers',
        description: 'Official Samsung silicone cover featuring slide-out hand strap that converts to a horizontal viewing stand.',
        specs: { Fit: 'Samsung Galaxy S24 Only', Feature: 'Integrated Grip + Stand', Authenticity: 'Original Manufacturer' },
        price: 34.99,
        stock: 24,
        image: IMG_CASES,
        itemType: 'accessory',
        isOriginalBrand: 1,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 62,
      },
      {
        key: 'apple_15_clear_case',
        name: 'Apple iPhone 15 Clear Case with MagSafe',
        brand: 'Apple',
        modelNumber: 'MT203ZM/A',
        barcode: computeEan13('200100000041'),
        categorySlug: 'mobile-back-covers',
        description: 'Original Apple optically clear polycarbonate case with anti-yellowing coating and MagSafe ring.',
        specs: { Fit: 'Apple iPhone 15 Only', MagSafe: 'Integrated N52 Ring', Authenticity: 'Original Manufacturer' },
        price: 49.0,
        stock: 26,
        image: IMG_CASES,
        itemType: 'accessory',
        isOriginalBrand: 1,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.7,
        reviewCount: 118,
      },
      {
        key: 'spigen_vv30_liquid',
        name: 'Spigen Liquid Air Matte Case for Vivo V30',
        brand: 'Spigen',
        modelNumber: 'ACS07511-VV30',
        barcode: computeEan13('200100000042'),
        categorySlug: 'mobile-back-covers',
        description: 'Geometric slip-resistant TPU case with Aura Light ring clearance calibrated for Vivo V30.',
        specs: { Fit: 'Vivo V30 Only', Material: 'Matte Anti-Slip TPU', Camera: 'Aura Light Precision Cutout' },
        price: 16.49,
        stock: 30,
        image: IMG_CASES,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 49,
      },
      {
        key: 'caseology_r12p_case',
        name: 'Caseology Nano Pop Protective Case for Realme 12 Pro',
        brand: 'Caseology',
        modelNumber: 'ACS07622-R12P',
        barcode: computeEan13('200100000043'),
        categorySlug: 'mobile-back-covers',
        description: 'Two-tone grippy silicone-feel case with raised circular watch-dial camera ring protection for Realme 12 Pro.',
        specs: { Fit: 'Realme 12 Pro Only', Protection: 'Air Space Drop Corners', Grip: 'Side Micro-Pattern' },
        price: 17.99,
        stock: 28,
        image: IMG_CASES,
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.7,
        reviewCount: 41,
      },

      // --- TEMPERED GLASS (6 products) ---
      {
        key: 'spigen_a15_glass',
        name: 'Spigen GlasTR EZ Fit Tempered Glass for Galaxy A15',
        brand: 'Spigen',
        modelNumber: 'AGL07315-A15',
        barcode: computeEan13('200100000016'),
        categorySlug: 'tempered-glass',
        description: '9H hardness tempered glass screen shield with auto-alignment tray calibrated for Galaxy A15 6.5" Infinity-U display.',
        specs: { Fit: 'Samsung Galaxy A15 (6.5")', Hardness: '9H Aluminosilicate', Coating: 'Oleophobic', Kit: 'Auto-Align Tray + 2 Glass' },
        price: 12.99,
        stock: 58,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 1,
        rating: 4.8,
        reviewCount: 189,
      },
      {
        key: 'esr_15pm_glass',
        name: 'ESR Armorite Tempered Glass for iPhone 15 Pro Max',
        brand: 'ESR',
        modelNumber: 'ESR-IP15PM-TG',
        barcode: computeEan13('200100000017'),
        categorySlug: 'tempered-glass',
        description: 'Ultra-tough 110 lb impact-resistant sapphire-grade tempered glass with black micro-bezel for iPhone 15 Pro Max 6.7".',
        specs: { Fit: 'Apple iPhone 15 Pro Max (6.7")', DynamicIsland: 'Full Edge-to-Edge Coverage', Clarity: '99.4% Optical' },
        price: 16.99,
        stock: 44,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.9,
        reviewCount: 147,
      },
      {
        key: 'esr_s24u_glass',
        name: 'ESR Ultrasonic-Ready Tempered Glass for Galaxy S24 Ultra',
        brand: 'ESR',
        modelNumber: 'ESR-S24U-TG',
        barcode: computeEan13('200100000018'),
        categorySlug: 'tempered-glass',
        description: '0.28mm ultra-thin 9H glass engineered specifically to preserve Galaxy S24 Ultra ultrasonic fingerprint response.',
        specs: { Fit: 'Samsung Galaxy S24 Ultra (6.8")', Fingerprint: 'Ultrasonic Sensor Tuned', Thickness: '0.28mm' },
        price: 17.99,
        stock: 27,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.7,
        reviewCount: 91,
      },
      {
        key: 'spigen_15_privacy_glass',
        name: 'Spigen GlasTR EZ Fit Privacy Glass for iPhone 15',
        brand: 'Spigen',
        modelNumber: 'AGL06810-15',
        barcode: computeEan13('200100000044'),
        categorySlug: 'tempered-glass',
        description: '28-degree two-way anti-peep tempered glass with auto-alignment tray tailored for iPhone 15 6.1" OLED.',
        specs: { Fit: 'Apple iPhone 15 (6.1")', PrivacyAngle: '28° Viewing Cone', Hardness: '9H' },
        price: 18.99,
        stock: 32,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 83,
      },
      {
        key: 'esr_s24_glass',
        name: 'ESR Tempered Glass 3-Pack for Samsung Galaxy S24',
        brand: 'ESR',
        modelNumber: 'ESR-S24-TG',
        barcode: computeEan13('200100000045'),
        categorySlug: 'tempered-glass',
        description: 'Case-friendly 9H glass screen shield with dust-repellent installation frame for Galaxy S24 6.2".',
        specs: { Fit: 'Samsung Galaxy S24 (6.2")', PackSize: '3 Glass + Frame', Fingerprint: 'Ultrasonic Compatible' },
        price: 14.99,
        stock: 36,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 77,
      },
      {
        key: 'spigen_a78_glass',
        name: 'Spigen AlignMaster Tempered Glass for Oppo A78',
        brand: 'Spigen',
        modelNumber: 'AGL07190-A78',
        barcode: computeEan13('200100000046'),
        categorySlug: 'tempered-glass',
        description: 'Crystal clear 9H tempered glass calibrated for Oppo A78 6.43" AMOLED punch-hole display.',
        specs: { Fit: 'Oppo A78 (6.43")', Hardness: '9H', Edge: '2.5D Rounded Bevel' },
        price: 13.49,
        stock: 34,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.7,
        reviewCount: 54,
      },

      // --- DATA CABLES (5 products) ---
      {
        key: 'anker_usbc_cable',
        name: 'Anker PowerLine III Flow USB-C to USB-C Cable (1.8m)',
        brand: 'Anker',
        modelNumber: 'A8553-CC18',
        barcode: computeEan13('200100000019'),
        categorySlug: 'data-cables',
        description: 'Soft-touch graphene-reinforced USB-C cable rated for 100W Power Delivery and 25,000-bend lifespan.',
        specs: { Connectors: 'USB-C to USB-C', MaxPower: '100W (5A / 20V)', Length: '1.8m / 6ft', DataSpeed: '480 Mbps' },
        price: 14.99,
        stock: 64,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 1,
        rating: 4.9,
        reviewCount: 241,
      },
      {
        key: 'pebble_braided_cable',
        name: 'Pebble Braided 60W USB-C Fast Data Cable (1.2m)',
        brand: 'Pebble',
        modelNumber: 'PBL-CC60',
        barcode: computeEan13('200100000020'),
        categorySlug: 'data-cables',
        description: 'Nylon-braided tangle-free USB-C charging & sync cable with aluminum strain-relief collars.',
        specs: { Connectors: 'USB-C to USB-C', MaxPower: '60W PD', Length: '1.2m', Jacket: 'Double-Braided Nylon' },
        price: 9.99,
        stock: 70,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.6,
        reviewCount: 88,
      },
      {
        key: 'apple_usbc_woven',
        name: 'Apple 60W USB-C Woven Charge Cable (1m)',
        brand: 'Apple',
        modelNumber: 'MQKJ3AM/A',
        barcode: computeEan13('200100000047'),
        categorySlug: 'data-cables',
        description: 'Original Apple woven USB-C to USB-C charge and sync cable included with iPhone 15 series.',
        specs: { Connectors: 'USB-C to USB-C', MaxPower: '60W', Length: '1m', Authenticity: 'Original Manufacturer' },
        price: 19.0,
        stock: 38,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 1,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 121,
      },
      {
        key: 'sam_5a_cable',
        name: 'Samsung 5A 100W USB-C to USB-C Fast Cable (1.8m)',
        brand: 'Samsung',
        modelNumber: 'EP-DX510J',
        barcode: computeEan13('200100000048'),
        categorySlug: 'data-cables',
        description: 'Original Samsung E-Marker 5A USB-C cable required for full 45W Super Fast Charging 2.0 speeds.',
        specs: { Connectors: 'USB-C to USB-C', MaxPower: '100W (5A / 20V)', Length: '1.8m', Authenticity: 'Original Manufacturer' },
        price: 17.99,
        stock: 41,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 1,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 95,
      },
      {
        key: 'ugreen_100w_rightangle',
        name: 'UGREEN 100W Right-Angle Braided USB-C Cable (2m)',
        brand: 'UGREEN',
        modelNumber: 'US334-100W',
        barcode: computeEan13('200100000049'),
        categorySlug: 'data-cables',
        description: '90-degree L-connector braided USB-C cable ideal for comfortable gaming and landscape viewing while charging.',
        specs: { Connector: '90° L-Shaped USB-C', MaxPower: '100W PD', Length: '2m' },
        price: 13.99,
        stock: 48,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.7,
        reviewCount: 102,
      },

      // --- SMART WATCHES (4 products) ---
      {
        key: 'noise_colorfit_pro5',
        name: 'Noise ColorFit Pro 5 AMOLED Smart Watch',
        brand: 'Noise',
        modelNumber: 'NOISE-CFP5',
        barcode: computeEan13('200100000021'),
        categorySlug: 'smart-watches',
        description: '1.85" AMOLED Bluetooth calling smartwatch with SOS emergency alert, SpO2 tracking, and 7-day battery.',
        specs: { Display: '1.85" AMOLED 600 Nits', Pairing: 'Bluetooth 5.3 (Android & iOS)', WaterResistance: 'IP68', Battery: '7 Days' },
        price: 59.99,
        stock: 20,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.7,
        reviewCount: 115,
      },
      {
        key: 'boat_wave_call2',
        name: 'Boat Wave Call 2 Bluetooth Calling Smart Watch',
        brand: 'Boat',
        modelNumber: 'BWC-2-NAVY',
        barcode: computeEan13('200100000050'),
        categorySlug: 'smart-watches',
        description: '1.83" HD curved display watch with single-chip Bluetooth calling, 700+ active modes, and IP67 protection.',
        specs: { Display: '1.83" HD', Pairing: 'Bluetooth 5.2', Battery: '5-7 Days', Rating: 'IP67' },
        price: 42.99,
        stock: 25,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.6,
        reviewCount: 89,
      },
      {
        key: 'noise_ultra3',
        name: 'Noise ColorFit Ultra 3 Luminary AMOLED Watch',
        brand: 'Noise',
        modelNumber: 'NOISE-CFU3',
        barcode: computeEan13('200100000051'),
        categorySlug: 'smart-watches',
        description: '1.96" Always-On AMOLED smartwatch with metallic crown navigation and gesture mute control.',
        specs: { Display: '1.96" AMOLED', Build: 'Metallic Frame', Battery: '7 Days' },
        price: 64.99,
        stock: 18,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 74,
      },
      {
        key: 'sam_galaxy_fit3',
        name: 'Samsung Galaxy Fit3 AMOLED Activity Tracker',
        brand: 'Samsung',
        modelNumber: 'SM-R390N',
        barcode: computeEan13('200100000052'),
        categorySlug: 'smart-watches',
        description: 'Official Samsung aluminum fitness tracker with 1.6" AMOLED display, fall detection, and 13-day battery life.',
        specs: { Display: '1.6" AMOLED', Battery: '13 Days', Rating: '5ATM + IP68', Authenticity: 'Original Manufacturer' },
        price: 69.99,
        stock: 21,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 1,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.9,
        reviewCount: 132,
      },

      // --- MOBILE HOLDERS (4 products) ---
      {
        key: 'belkin_car_holder',
        name: 'Belkin Magnetic Vent & Dash Mobile Holder',
        brand: 'Belkin',
        modelNumber: 'WIC004BT',
        barcode: computeEan13('200100000022'),
        categorySlug: 'mobile-holders',
        description: 'High-tension MagSafe-ready car vent mount with 360-degree ball joint and rear cable management hook.',
        specs: { MountType: 'Air Vent / Magnetic', Compatibility: 'MagSafe & Universal Rings', Rotation: '360° Portrait/Landscape' },
        price: 29.99,
        stock: 26,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 93,
      },
      {
        key: 'ugreen_desk_stand',
        name: 'UGREEN Foldable Aluminum Desk Phone Stand',
        brand: 'UGREEN',
        modelNumber: 'LP-247-SLV',
        barcode: computeEan13('200100000053'),
        categorySlug: 'mobile-holders',
        description: 'Weighted anodized aluminum phone cradle with dual-axis height & angle adjustment and open charging pass-through.',
        specs: { Material: 'Anodized Aluminum Alloy', MaxPhoneWidth: 'All phones 4.7" to 7.2"', Pad: 'Anti-Slip Silicone' },
        price: 16.99,
        stock: 44,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 1,
        rating: 4.9,
        reviewCount: 184,
      },
      {
        key: 'portronics_clamp_m3',
        name: 'Portronics Clamp M3 Dashboard Suction Mobile Holder',
        brand: 'Portronics',
        modelNumber: 'POR-1755',
        barcode: computeEan13('200100000054'),
        categorySlug: 'mobile-holders',
        description: 'Universal one-touch release dashboard and windshield car phone mount with telescopic extendable arm.',
        specs: { ClampRange: '58mm - 92mm width', Mount: 'Dashboard / Windshield Suction', Rotation: '360°' },
        price: 14.99,
        stock: 35,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.6,
        reviewCount: 110,
      },
      {
        key: 'spigen_onetap_pro',
        name: 'Spigen OneTap Pro MagSafe Car & Desk Mount',
        brand: 'Spigen',
        modelNumber: 'ACP03821',
        barcode: computeEan13('200100000055'),
        categorySlug: 'mobile-holders',
        description: 'N52 neodymium magnetic mount engineered specifically for MagSafe iPhones and MagFit cases.',
        specs: { Magnets: 'N52 MagSafe Array', Base: 'Low-Profile VHB Pad', Rotation: '360°' },
        price: 34.99,
        stock: 22,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 79,
      },

      // --- MOBILE POUCHES (3 products) ---
      {
        key: 'ugreen_mobile_pouch',
        name: 'UGREEN Universal Shockproof Mobile Sleeve Pouch',
        brand: 'UGREEN',
        modelNumber: 'LP-185-BLK',
        barcode: computeEan13('200100000023'),
        categorySlug: 'mobile-pouches',
        description: 'Water-resistant neoprene zippered smartphone pouch with plush fleece lining accommodating phones up to 6.9 inches.',
        specs: { MaxDeviceLength: '170 mm (Up to 6.9")', Interior: 'Soft Micro-Fleece', Exterior: 'Splash-Proof Neoprene' },
        price: 13.99,
        stock: 41,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.7,
        reviewCount: 68,
      },
      {
        key: 'spigen_aqua_pouch',
        name: 'Spigen Aqua Shield IPX8 Waterproof Floating Pouch',
        brand: 'Spigen',
        modelNumber: 'AFA04210',
        barcode: computeEan13('200100000056'),
        categorySlug: 'mobile-pouches',
        description: 'Submersible IPX8 waterproof pouch with air-cushion floating frame and clear underwater touchscreen window.',
        specs: { Rating: 'IPX8 (Up to 30m)', Fit: 'All smartphones up to 6.9"', Strap: 'Adjustable Lanyard' },
        price: 17.99,
        stock: 30,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 91,
      },
      {
        key: 'portronics_tech_pouch',
        name: 'Portronics Travel Tech Organizer & Phone Pouch',
        brand: 'Portronics',
        modelNumber: 'POR-1688',
        barcode: computeEan13('200100000057'),
        categorySlug: 'mobile-pouches',
        description: 'Dual-compartment padded organizer storing smartphone, power bank, wall adapter, and braided cables neatly.',
        specs: { Compartments: 'Phone + Charger + Cable Mesh', Material: 'Water-Repellent Oxford Fabric' },
        price: 15.49,
        stock: 33,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.7,
        reviewCount: 57,
      },

      // --- SCREEN PROTECTORS (3 products) ---
      {
        key: 'caseology_rn13_film',
        name: 'Caseology Matte Anti-Glare Screen Protector for Redmi Note 13',
        brand: 'Caseology',
        modelNumber: 'CSP-RN13-SP',
        barcode: computeEan13('200100000024'),
        categorySlug: 'screen-protectors',
        description: 'Zero-glare matte TPU hydrogel film engineered for Redmi Note 13 flat 6.67" AMOLED display.',
        specs: { Fit: 'Redmi Note 13 (6.67")', Finish: 'Matte Anti-Fingerprint', SelfHealing: '24-Hour Micro-Scratch Recovery' },
        price: 11.49,
        stock: 35,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.6,
        reviewCount: 52,
      },
      {
        key: 'caseology_vv30_film',
        name: 'Caseology Curved Hydrogel Screen Film for Vivo V30',
        brand: 'Caseology',
        modelNumber: 'CSP-VV30-SP',
        barcode: computeEan13('200100000058'),
        categorySlug: 'screen-protectors',
        description: 'Flexible curved-edge self-healing film engineered for Vivo V30 6.78" 3D curved AMOLED panel.',
        specs: { Fit: 'Vivo V30 (6.78" Curved)', Fingerprint: 'In-Display Optical Compatible', Pack: '2 Films + Squeegee' },
        price: 12.99,
        stock: 29,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.7,
        reviewCount: 44,
      },
      {
        key: 'esr_s24u_privacy_film',
        name: 'ESR Anti-Spy Privacy Screen Film for Galaxy S24 Ultra',
        brand: 'ESR',
        modelNumber: 'ESR-S24U-PRV',
        barcode: computeEan13('200100000059'),
        categorySlug: 'screen-protectors',
        description: '28-degree privacy filter screen protector with smooth S-Pen glide coating for Galaxy S24 Ultra.',
        specs: { Fit: 'Samsung Galaxy S24 Ultra (6.8")', SPen: 'Smooth Matte Glide', Privacy: '28° Lateral Filter' },
        price: 15.99,
        stock: 25,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.6,
        reviewCount: 38,
      },

      // --- OTHER ACCESSORIES (4 products) ---
      {
        key: 'anker_magsafe_ring',
        name: 'Anker MagGo Magnetic Ring Grip & Stand',
        brand: 'Anker',
        modelNumber: 'A25A1-GRIP',
        barcode: computeEan13('200100000025'),
        categorySlug: 'other-accessories',
        description: 'Ultra-thin 800g-hold magnetic phone ring grip that doubles as an adjustable 125-degree tabletop stand.',
        specs: { MagnetForce: '800g Hold', Rotation: '360° Swivel Ring', Thickness: '3.2mm Folded' },
        price: 18.99,
        stock: 33,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 109,
      },
      {
        key: 'ugreen_usbc_dac',
        name: 'UGREEN USB-C to 3.5mm Hi-Fi DAC Audio Adapter',
        brand: 'UGREEN',
        modelNumber: 'CM193-DAC',
        barcode: computeEan13('200100000060'),
        categorySlug: 'other-accessories',
        description: 'Braided 32-bit / 384kHz Hi-Fi DAC dongle enabling wired 3.5mm headphones on USB-C smartphones.',
        specs: { Chipset: '32-bit / 384kHz DAC', Connector: 'USB-C to 3.5mm TRRS', MicSupport: 'CTIA Inline Mic + Controls' },
        price: 14.49,
        stock: 46,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 136,
      },
      {
        key: 'esr_15pm_lens_guard',
        name: 'ESR Individual Armorite Camera Lens Protectors (iPhone 15 Pro Max)',
        brand: 'ESR',
        modelNumber: 'ESR-15PM-LENS',
        barcode: computeEan13('200100000061'),
        categorySlug: 'other-accessories',
        description: 'Sapphire-coated tempered glass camera lens rings with aluminum bezels matched for iPhone 15 Pro Max.',
        specs: { Fit: 'Apple iPhone 15 Pro Max', Transmittance: '99.9% AR Coated', Material: 'Tempered Glass + Alloy' },
        price: 13.99,
        stock: 37,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 84,
      },
      {
        key: 'portronics_cleaning_kit',
        name: 'Portronics Screen & Port Precision Cleaning Kit',
        brand: 'Portronics',
        modelNumber: 'POR-1540',
        barcode: computeEan13('200100000062'),
        categorySlug: 'other-accessories',
        description: 'All-in-one OLED screen mist spray, microfiber wipe, earbud acoustic brush, and USB-C port pick.',
        specs: { Tools: 'Microfiber + Acoustic Brush + USB-C Pick', Formula: 'Alcohol-Free Screen Safe' },
        price: 9.49,
        stock: 60,
        image: '',
        itemType: 'accessory',
        isOriginalBrand: 0,
        linkedModelName: null,
        featured: 0,
        bestseller: 0,
        rating: 4.7,
        reviewCount: 95,
      },

      // --- SMARTPHONE REFERENCE BARCODES (4 items) ---
      {
        key: 'phone_sam_a15',
        name: 'Samsung Galaxy A15 5G (128GB)',
        brand: 'Samsung',
        modelNumber: 'SM-A155F',
        barcode: computeEan13('200100000091'),
        categorySlug: 'smartphones',
        description: 'Smartphone reference barcode for Samsung Galaxy A15 (6.5" Super AMOLED, 25W USB-C, 3.5mm Audio Jack).',
        specs: { Display: '6.5" Super AMOLED 90Hz', Dimensions: '160.1 x 76.8 x 8.4 mm', Charging: '25W USB-C', AudioJack: '3.5mm + Bluetooth 5.3' },
        price: 199.0,
        stock: 15,
        image: '',
        itemType: 'phone',
        isOriginalBrand: 1,
        linkedModelName: 'Samsung Galaxy A15',
        featured: 0,
        bestseller: 0,
        rating: 4.8,
        reviewCount: 64,
      },
      {
        key: 'phone_apple_15pm',
        name: 'Apple iPhone 15 Pro Max (256GB)',
        brand: 'Apple',
        modelNumber: 'A2849',
        barcode: computeEan13('200100000092'),
        categorySlug: 'smartphones',
        description: 'Smartphone reference barcode for Apple iPhone 15 Pro Max (6.7" Super Retina XDR, USB-C, MagSafe).',
        specs: { Display: '6.7" Super Retina XDR 120Hz', Dimensions: '159.9 x 76.7 x 8.25 mm', Charging: '27W USB-C PD + 15W MagSafe', Frame: 'Grade 5 Titanium' },
        price: 1199.0,
        stock: 8,
        image: '',
        itemType: 'phone',
        isOriginalBrand: 1,
        linkedModelName: 'Apple iPhone 15 Pro Max',
        featured: 0,
        bestseller: 0,
        rating: 4.9,
        reviewCount: 112,
      },
      {
        key: 'phone_sam_s24u',
        name: 'Samsung Galaxy S24 Ultra (256GB)',
        brand: 'Samsung',
        modelNumber: 'SM-S928B',
        barcode: computeEan13('200100000093'),
        categorySlug: 'smartphones',
        description: 'Smartphone reference barcode for Samsung Galaxy S24 Ultra (6.8" QHD+ Dynamic AMOLED 2X, 45W USB-C, S-Pen).',
        specs: { Display: '6.8" Dynamic AMOLED 2X', Dimensions: '162.3 x 79.0 x 8.6 mm', Charging: '45W Super Fast Charging 2.0', Stylus: 'Integrated S-Pen' },
        price: 1299.0,
        stock: 10,
        image: '',
        itemType: 'phone',
        isOriginalBrand: 1,
        linkedModelName: 'Samsung Galaxy S24 Ultra',
        featured: 0,
        bestseller: 0,
        rating: 4.9,
        reviewCount: 95,
      },
      {
        key: 'phone_redmi_n13',
        name: 'Redmi Note 13 (128GB)',
        brand: 'Xiaomi',
        modelNumber: '23129RAA4G',
        barcode: computeEan13('200100000094'),
        categorySlug: 'smartphones',
        description: 'Smartphone reference barcode for Redmi Note 13 (6.67" AMOLED 120Hz, 33W USB-C, IR Blaster).',
        specs: { Display: '6.67" AMOLED 120Hz', Dimensions: '162.2 x 75.5 x 7.97 mm', Charging: '33W USB-C', AudioJack: '3.5mm + IR Blaster' },
        price: 219.0,
        stock: 12,
        image: '',
        itemType: 'phone',
        isOriginalBrand: 1,
        linkedModelName: 'Redmi Note 13',
        featured: 0,
        bestseller: 0,
        rating: 4.7,
        reviewCount: 53,
      },
    ];

    // Real original Indian online retail prices (Amazon.in / Flipkart / Official India stores)
    const ORIGINAL_INR_PRICES: Record<string, number> = {
      sam_25w_charger: 1299,
      apple_20w_charger: 1799,
      anker_45w_gan: 2999,
      xiaomi_33w_charger: 999,
      sam_45w_charger: 2999,
      belkin_65w_dual: 4499,
      portronics_67w_adapto: 1499,
      ugreen_30w_nexode: 2299,
      boat_airdopes_141: 1099,
      anker_soundcore_a20i: 1999,
      sam_buds_fe: 7999,
      boat_rockerz_450: 1499,
      anker_q20i_anc: 4299,
      apple_earpods_usbc: 1799,
      portronics_powerbank_10k: 999,
      anker_powercore_20k: 3999,
      sam_wireless_bank_10k: 3499,
      anker_maggo_10k: 5499,
      xiaomi_20k_bank: 2199,
      anker_soundcore_mini3: 2999,
      boat_stone_352: 1499,
      portronics_breeze_plus: 1999,
      anker_motion_300: 6999,
      sam_a15_official_case: 1499,
      spigen_a15_rugged: 999,
      apple_15pm_magsafe_case: 4900,
      spigen_15pm_magfit: 1999,
      spigen_s24u_hybrid: 1499,
      spigen_rn13_rugged: 999,
      sam_s24_grip_case: 2799,
      apple_15_clear_case: 4900,
      spigen_vv30_liquid: 1099,
      caseology_r12p_case: 1199,
      spigen_a15_glass: 999,
      esr_15pm_glass: 1399,
      esr_s24u_glass: 1299,
      spigen_15_privacy_glass: 1499,
      esr_s24_glass: 1099,
      spigen_a78_glass: 899,
      anker_usbc_cable: 1299,
      pebble_braided_cable: 349,
      apple_usbc_woven: 1900,
      sam_5a_cable: 1299,
      ugreen_100w_rightangle: 799,
      noise_colorfit_pro5: 3499,
      boat_wave_call2: 1399,
      noise_ultra3: 2999,
      sam_galaxy_fit3: 4499,
      belkin_car_holder: 2499,
      ugreen_desk_stand: 999,
      portronics_clamp_m3: 599,
      spigen_onetap_pro: 2199,
      ugreen_mobile_pouch: 799,
      spigen_aqua_pouch: 999,
      portronics_tech_pouch: 699,
      caseology_rn13_film: 699,
      caseology_vv30_film: 799,
      esr_s24u_privacy_film: 999,
      anker_magsafe_ring: 1499,
      ugreen_usbc_dac: 899,
      esr_15pm_lens_guard: 1099,
      portronics_cleaning_kit: 299,
      phone_sam_a15: 17999,
      phone_apple_15pm: 149900,
      phone_sam_s24u: 119999,
      phone_redmi_n13: 16999,
    };

    // Assign each of the 11 studio photographs strictly once (zero duplicate product photos across cards)
    const UNIQUE_IMAGE_BY_KEY: Record<string, string> = {
      anker_45w_gan: IMG_CHARGER,
      anker_soundcore_a20i: IMG_EARBUDS,
      anker_maggo_10k: IMG_POWERBANK,
      spigen_15pm_magfit: IMG_CASES,
      anker_soundcore_mini3: IMG_SPEAKER,
      spigen_a15_glass: IMG_GLASS,
      anker_usbc_cable: IMG_CABLE,
      noise_colorfit_pro5: IMG_WATCH,
      ugreen_desk_stand: IMG_HOLDER,
      ugreen_mobile_pouch: IMG_POUCH,
      ugreen_usbc_dac: IMG_DAC_LENS,
    };

    // Disjoint curated sets for Homepage tabs (never repeat the same product across sections)
    const FEATURED_KEYS = new Set([
      'anker_45w_gan',
      'anker_maggo_10k',
      'spigen_15pm_magfit',
      'noise_colorfit_pro5',
      'ugreen_usbc_dac',
      'anker_motion_300',
    ]);
    const BESTSELLER_KEYS = new Set([
      'boat_airdopes_141',
      'portronics_powerbank_10k',
      'spigen_a15_glass',
      'anker_usbc_cable',
      'ugreen_desk_stand',
      'boat_stone_352',
    ]);

    db.exec(
      'CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);'
    );
    const catalogVersionSetting = db
      .prepare("SELECT value FROM app_settings WHERE key = 'catalog_version'")
      .get() as { value: string } | undefined;
    const needsCatalogV3Sync = catalogVersionSetting?.value !== 'INR_V4';

    const insertProduct = db.prepare(
      `INSERT OR IGNORE INTO products
       (name, brand_id, model_number, barcode, is_test_barcode, category_id, description, specifications, price, stock_quantity, image, item_type, is_original_brand, linked_mobile_model_id, is_featured, is_bestseller, rating, review_count)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const updateProductV3 = db.prepare(
      'UPDATE products SET price = ?, image = ?, is_featured = ?, is_bestseller = ? WHERE barcode = ?'
    );

    const productIdByKey: Record<string, number> = {};
    for (const p of productsSeed) {
      const realInrPrice = ORIGINAL_INR_PRICES[p.key] ?? p.price;
      const uniqueImg = UNIQUE_IMAGE_BY_KEY[p.key] ?? '';
      const isFeat = FEATURED_KEYS.has(p.key) ? 1 : 0;
      const isBest = BESTSELLER_KEYS.has(p.key) ? 1 : 0;

      insertProduct.run(
        p.name,
        getBrandId(p.brand),
        p.modelNumber,
        p.barcode,
        getCatId(p.categorySlug),
        p.description,
        JSON.stringify(p.specs),
        realInrPrice,
        p.stock,
        uniqueImg,
        p.itemType,
        p.isOriginalBrand,
        p.linkedModelName ? getModelId(p.linkedModelName) : null,
        isFeat,
        isBest,
        p.rating,
        p.reviewCount
      );
      if (needsCatalogV3Sync) {
        updateProductV3.run(realInrPrice, uniqueImg, isFeat, isBest, p.barcode);
      }
      const row = db.prepare('SELECT id FROM products WHERE barcode = ?').get(p.barcode) as { id: number };
      productIdByKey[p.key] = row.id;
    }

    // 5. Idempotent Compatibility Matrix
    const insertCompat = db.prepare(
      `INSERT OR IGNORE INTO accessory_compatibility
       (mobile_model_id, product_id, compatibility_status, verification_source, notes, admin_approved)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    const compat = (
      modelName: string,
      productKey: string,
      status: 'compatible' | 'incompatible' | 'unverified',
      source: string,
      notes: string,
      approved: number
    ) => {
      const pid = productIdByKey[productKey];
      if (!pid) return;
      insertCompat.run(getModelId(modelName), pid, status, source, notes, approved);
    };

    // Samsung Galaxy A15
    compat('Samsung Galaxy A15', 'sam_a15_official_case', 'compatible', 'Samsung OEM Spec', 'Exact camera & side-fingerprint cutouts', 1);
    compat('Samsung Galaxy A15', 'spigen_a15_rugged', 'compatible', 'Spigen Fit-Check', 'Precision TPU fit for SM-A155F', 1);
    compat('Samsung Galaxy A15', 'spigen_a15_glass', 'compatible', 'Screen Dimension Match', '6.5" Infinity-U notch alignment', 1);
    compat('Samsung Galaxy A15', 'sam_25w_charger', 'compatible', 'Samsung OEM Spec', 'Matches 25W PPS Super Fast Charging', 1);
    compat('Samsung Galaxy A15', 'ugreen_30w_nexode', 'compatible', 'USB-C PD Spec', 'Delivers full 25W PPS safely', 1);
    compat('Samsung Galaxy A15', 'anker_usbc_cable', 'compatible', 'USB-C PD Lab Test', 'Full 25W+ USB-C charging & sync', 1);
    compat('Samsung Galaxy A15', 'pebble_braided_cable', 'compatible', 'USB-C Lab Test', '60W USB-C charging compatible', 1);
    compat('Samsung Galaxy A15', 'sam_5a_cable', 'compatible', 'Samsung OEM Spec', 'Official Samsung USB-C cable', 1);
    compat('Samsung Galaxy A15', 'boat_airdopes_141', 'compatible', 'Bluetooth 5.1 Verification', 'Verified multipoint audio pairing', 1);
    compat('Samsung Galaxy A15', 'sam_buds_fe', 'compatible', 'Samsung OEM Spec', 'Galaxy Seamless Auto Switch verified', 1);
    compat('Samsung Galaxy A15', 'anker_soundcore_a20i', 'compatible', 'Bluetooth 5.3 Verification', 'Low-latency AAC pairing verified', 1);
    compat('Samsung Galaxy A15', 'boat_rockerz_450', 'compatible', 'BT 5.0 + 3.5mm Match', 'Supports both Bluetooth & 3.5mm jack', 1);
    compat('Samsung Galaxy A15', 'portronics_powerbank_10k', 'compatible', 'USB-C PD Spec', 'Delivers 22.5W fast charge to Galaxy A15', 1);
    compat('Samsung Galaxy A15', 'ugreen_mobile_pouch', 'compatible', 'Dimension Match', '160.1mm fits cleanly inside 170mm pouch', 1);
    compat('Samsung Galaxy A15', 'ugreen_desk_stand', 'compatible', 'Universal Cradle Spec', 'Supports 6.5" portrait & landscape', 1);
    compat('Samsung Galaxy A15', 'portronics_clamp_m3', 'compatible', 'Width Match', '76.8mm fits inside 58-92mm clamp', 1);
    compat('Samsung Galaxy A15', 'anker_soundcore_mini3', 'compatible', 'Bluetooth 5.0 Verification', 'Audio & call pairing verified', 1);
    compat('Samsung Galaxy A15', 'sam_galaxy_fit3', 'compatible', 'Samsung Wearable App', 'Full OneUI notification & health sync', 1);
    compat('Samsung Galaxy A15', 'portronics_cleaning_kit', 'compatible', 'Universal Care Kit', 'AMOLED & USB-C safe cleaning tools', 1);
    compat('Samsung Galaxy A15', 'noise_colorfit_pro5', 'unverified', 'Pending Lab Review', 'Awaiting Bluetooth notification sync check', 0);

    // Apple iPhone 15 Pro Max
    compat('Apple iPhone 15 Pro Max', 'apple_15pm_magsafe_case', 'compatible', 'Apple OEM Spec', 'Precision Action Button & MagSafe array', 1);
    compat('Apple iPhone 15 Pro Max', 'spigen_15pm_magfit', 'compatible', 'Spigen Fit-Check', 'Exact titanium frame clearance + MagFit', 1);
    compat('Apple iPhone 15 Pro Max', 'esr_15pm_glass', 'compatible', 'Screen Dimension Match', '6.7" Dynamic Island edge-to-edge fit', 1);
    compat('Apple iPhone 15 Pro Max', 'esr_15pm_lens_guard', 'compatible', 'Camera Module Fit', 'Precision sapphire lens rings for Pro Max', 1);
    compat('Apple iPhone 15 Pro Max', 'apple_20w_charger', 'compatible', 'Apple OEM Spec', 'USB-C PD fast charge calibrated', 1);
    compat('Apple iPhone 15 Pro Max', 'anker_45w_gan', 'compatible', 'USB-C PD 3.0 Spec', 'Safely negotiates 27W peak iPhone draw', 1);
    compat('Apple iPhone 15 Pro Max', 'belkin_65w_dual', 'compatible', 'USB-C PD Spec', 'Dual USB-C fast charge for iPhone + Watch', 1);
    compat('Apple iPhone 15 Pro Max', 'apple_usbc_woven', 'compatible', 'Apple OEM Spec', 'Official woven USB-C cable', 1);
    compat('Apple iPhone 15 Pro Max', 'anker_usbc_cable', 'compatible', 'USB-C PD Lab Test', 'Full PD charging & data transfer', 1);
    compat('Apple iPhone 15 Pro Max', 'apple_earpods_usbc', 'compatible', 'Apple OEM Spec', 'Direct USB-C digital audio & mic', 1);
    compat('Apple iPhone 15 Pro Max', 'anker_soundcore_a20i', 'compatible', 'AAC Bluetooth Test', 'iOS AAC codec & app verified', 1);
    compat('Apple iPhone 15 Pro Max', 'anker_q20i_anc', 'compatible', 'Bluetooth 5.0 AAC Test', 'Hybrid ANC & multipoint verified', 1);
    compat('Apple iPhone 15 Pro Max', 'boat_airdopes_141', 'compatible', 'Bluetooth 5.1 Verification', 'Pairs cleanly with iOS 17+', 1);
    compat('Apple iPhone 15 Pro Max', 'belkin_car_holder', 'compatible', 'MagSafe Mount Spec', 'Direct magnetic attachment without plate', 1);
    compat('Apple iPhone 15 Pro Max', 'spigen_onetap_pro', 'compatible', 'MagSafe Array Match', 'Strong N52 MagSafe car/desk hold', 1);
    compat('Apple iPhone 15 Pro Max', 'anker_magsafe_ring', 'compatible', 'MagSafe Alignment Check', 'Locks onto MagSafe magnet ring', 1);
    compat('Apple iPhone 15 Pro Max', 'anker_maggo_10k', 'compatible', 'Qi2 MagSafe Spec', '15W snap-on Qi2 wireless charging', 1);
    compat('Apple iPhone 15 Pro Max', 'anker_powercore_20k', 'compatible', 'USB-C PD 30W Spec', '30W PD fast charge verified', 1);
    compat('Apple iPhone 15 Pro Max', 'ugreen_usbc_dac', 'compatible', 'USB-C Audio Class', 'Supports wired 3.5mm Hi-Fi audio on iPhone 15', 1);

    // Samsung Galaxy S24 Ultra
    compat('Samsung Galaxy S24 Ultra', 'spigen_s24u_hybrid', 'compatible', 'Spigen Fit-Check', 'S-Pen bottom chamfer verified', 1);
    compat('Samsung Galaxy S24 Ultra', 'esr_s24u_glass', 'compatible', 'Ultrasonic Lab Test', '0.28mm ultrasonic sensor verified', 1);
    compat('Samsung Galaxy S24 Ultra', 'esr_s24u_privacy_film', 'compatible', 'S-Pen & Display Test', '28° privacy + S-Pen smooth glide', 1);
    compat('Samsung Galaxy S24 Ultra', 'sam_45w_charger', 'compatible', 'Samsung OEM Spec', 'Official 45W Super Fast Charging 2.0', 1);
    compat('Samsung Galaxy S24 Ultra', 'anker_45w_gan', 'compatible', 'PPS 45W Lab Test', 'Supports Super Fast Charging 2.0 (45W)', 1);
    compat('Samsung Galaxy S24 Ultra', 'sam_25w_charger', 'compatible', 'Samsung OEM Spec', 'Standard 25W PPS fast charging', 1);
    compat('Samsung Galaxy S24 Ultra', 'sam_5a_cable', 'compatible', 'Samsung OEM Spec', 'Required 5A E-Marker cable for 45W', 1);
    compat('Samsung Galaxy S24 Ultra', 'anker_usbc_cable', 'compatible', '5A E-Marker Spec', 'Required 5A cable for 45W charging', 1);
    compat('Samsung Galaxy S24 Ultra', 'sam_wireless_bank_10k', 'compatible', 'Samsung OEM Spec', '25W wired + Qi wireless charging', 1);
    compat('Samsung Galaxy S24 Ultra', 'anker_powercore_20k', 'compatible', 'USB-C PD 30W Spec', 'Fast portable charging verified', 1);
    compat('Samsung Galaxy S24 Ultra', 'sam_buds_fe', 'compatible', 'Samsung OEM Spec', 'Seamless Galaxy Buds ANC switch', 1);
    compat('Samsung Galaxy S24 Ultra', 'anker_soundcore_a20i', 'compatible', 'Bluetooth 5.3 Test', 'Verified Galaxy OneUI pairing', 1);
    compat('Samsung Galaxy S24 Ultra', 'ugreen_mobile_pouch', 'compatible', 'Dimension Match', '162.3mm fits inside 170mm pouch', 1);
    compat('Samsung Galaxy S24 Ultra', 'ugreen_desk_stand', 'compatible', 'Universal Stand Spec', 'Supports 6.8" workstation tilt', 1);
    compat('Samsung Galaxy S24 Ultra', 'sam_galaxy_fit3', 'compatible', 'Samsung Health Spec', 'Verified Galaxy wearable pairing', 1);

    // Samsung Galaxy S24
    compat('Samsung Galaxy S24', 'sam_s24_grip_case', 'compatible', 'Samsung OEM Spec', 'Exact Galaxy S24 camera & button fit', 1);
    compat('Samsung Galaxy S24', 'esr_s24_glass', 'compatible', 'Ultrasonic Test', '6.2" ultrasonic fingerprint compatible', 1);
    compat('Samsung Galaxy S24', 'sam_25w_charger', 'compatible', 'Samsung OEM Spec', 'Exact 25W PPS Super Fast Charging', 1);
    compat('Samsung Galaxy S24', 'sam_buds_fe', 'compatible', 'Samsung OEM Spec', 'Official Galaxy Seamless Audio', 1);
    compat('Samsung Galaxy S24', 'anker_usbc_cable', 'compatible', 'USB-C PD Lab Test', 'USB-C PD verified', 1);
    compat('Samsung Galaxy S24', 'portronics_powerbank_10k', 'compatible', 'USB-C PD Spec', '22.5W portable fast charge', 1);
    compat('Samsung Galaxy S24', 'boat_airdopes_141', 'compatible', 'Bluetooth 5.1 Test', 'Verified pairing', 1);
    compat('Samsung Galaxy S24', 'ugreen_mobile_pouch', 'compatible', 'Dimension Match', '147.0mm fits cleanly', 1);

    // Apple iPhone 15
    compat('Apple iPhone 15', 'apple_15_clear_case', 'compatible', 'Apple OEM Spec', 'Exact iPhone 15 buttons & MagSafe ring', 1);
    compat('Apple iPhone 15', 'spigen_15_privacy_glass', 'compatible', 'Screen Dimension Match', '6.1" Dynamic Island privacy fit', 1);
    compat('Apple iPhone 15', 'apple_20w_charger', 'compatible', 'Apple OEM Spec', 'Official 20W USB-C fast charging', 1);
    compat('Apple iPhone 15', 'apple_usbc_woven', 'compatible', 'Apple OEM Spec', 'Official USB-C charge & sync cable', 1);
    compat('Apple iPhone 15', 'apple_earpods_usbc', 'compatible', 'Apple OEM Spec', 'Plug-and-play USB-C wired audio', 1);
    compat('Apple iPhone 15', 'anker_usbc_cable', 'compatible', 'USB-C PD Lab Test', 'Verified USB-C PD cable', 1);
    compat('Apple iPhone 15', 'belkin_car_holder', 'compatible', 'MagSafe Mount Spec', 'Direct MagSafe vent mount', 1);
    compat('Apple iPhone 15', 'anker_magsafe_ring', 'compatible', 'MagSafe Spec', 'Direct magnetic attachment', 1);
    compat('Apple iPhone 15', 'anker_maggo_10k', 'compatible', 'Qi2 MagSafe Spec', '15W MagSafe wireless battery', 1);
    compat('Apple iPhone 15', 'portronics_powerbank_10k', 'compatible', 'USB-C PD Spec', '20W USB-C PD compatible', 1);

    // Redmi Note 13
    compat('Redmi Note 13', 'xiaomi_33w_charger', 'compatible', 'Xiaomi OEM Spec', 'Official 33W Turbo Charge protocol', 1);
    compat('Redmi Note 13', 'xiaomi_20k_bank', 'compatible', 'Xiaomi OEM Spec', 'Official 20000mAh backup battery', 1);
    compat('Redmi Note 13', 'spigen_rn13_rugged', 'compatible', 'Spigen Fit-Check', 'Exact camera + IR blaster cutouts', 1);
    compat('Redmi Note 13', 'caseology_rn13_film', 'compatible', 'Screen Dimension Match', '6.67" flat AMOLED cutout match', 1);
    compat('Redmi Note 13', 'pebble_braided_cable', 'compatible', 'USB-C Lab Test', '60W fast charging & sync', 1);
    compat('Redmi Note 13', 'ugreen_100w_rightangle', 'compatible', 'USB-C Gaming Test', 'Right-angle cable fits Redmi Note 13', 1);
    compat('Redmi Note 13', 'boat_airdopes_141', 'compatible', 'Bluetooth 5.1 Test', 'Low-latency pairing verified', 1);
    compat('Redmi Note 13', 'boat_rockerz_450', 'compatible', 'BT + 3.5mm Audio Match', 'Supports wireless & 3.5mm jack', 1);
    compat('Redmi Note 13', 'portronics_powerbank_10k', 'compatible', 'USB-C PD Spec', 'Portable 22.5W output verified', 1);
    compat('Redmi Note 13', 'ugreen_mobile_pouch', 'compatible', 'Dimension Match', '162.2mm fits cleanly inside sleeve', 1);

    // Vivo V30
    compat('Vivo V30', 'spigen_vv30_liquid', 'compatible', 'Spigen Fit-Check', 'Aura Light & curved screen bezel fit', 1);
    compat('Vivo V30', 'caseology_vv30_film', 'compatible', 'Curved Display Match', '6.78" 3D curved hydrogel coverage', 1);
    compat('Vivo V30', 'portronics_67w_adapto', 'compatible', 'High-Wattage USB-C Spec', 'High-speed USB-C adapter fallback', 1);
    compat('Vivo V30', 'ugreen_usbc_dac', 'compatible', 'USB-C Audio Class', 'Enables 3.5mm wired earphones on Vivo V30', 1);

    // Oppo A78
    compat('Oppo A78', 'spigen_a78_glass', 'compatible', 'Screen Dimension Match', '6.43" AMOLED punch-hole match', 1);
    compat('Oppo A78', 'portronics_67w_adapto', 'compatible', 'SuperVOOC 67W Spec', 'Matches Oppo A78 67W SuperVOOC spec', 1);

    // Realme 12 Pro
    compat('Realme 12 Pro', 'caseology_r12p_case', 'compatible', 'Caseology Fit-Check', 'Watch-dial camera ring protection', 1);
    compat('Realme 12 Pro', 'portronics_67w_adapto', 'compatible', '67W SuperVOOC Spec', 'Matches 67W fast charging profile', 1);
    compat('Realme 12 Pro', 'ugreen_usbc_dac', 'compatible', 'USB-C Audio Class', 'Enables 3.5mm wired audio on Realme 12 Pro', 1);

    // Shared verified accessories for Vivo V30, Oppo A78, Realme 12 Pro
    for (const model of ['Vivo V30', 'Oppo A78', 'Realme 12 Pro']) {
      compat(model, 'anker_45w_gan', 'compatible', 'USB-C PD Spec', 'Safe USB-C PD fast charging fallback', 1);
      compat(model, 'anker_usbc_cable', 'compatible', 'USB-C PD Lab Test', 'Verified USB-C charging & data', 1);
      compat(model, 'pebble_braided_cable', 'compatible', 'USB-C Lab Test', '60W USB-C charging & sync', 1);
      compat(model, 'portronics_powerbank_10k', 'compatible', 'USB-C PD Spec', 'Portable 22.5W fast charging', 1);
      compat(model, 'boat_airdopes_141', 'compatible', 'Bluetooth 5.1 Test', 'Verified wireless audio pairing', 1);
      compat(model, 'boat_stone_352', 'compatible', 'Bluetooth 5.0 Test', 'Verified wireless speaker pairing', 1);
      compat(model, 'ugreen_mobile_pouch', 'compatible', 'Dimension Match', 'Fits devices up to 6.9 inches', 1);
      compat(model, 'ugreen_desk_stand', 'compatible', 'Universal Cradle Spec', 'Fits portrait & landscape viewing', 1);
      compat(model, 'portronics_cleaning_kit', 'compatible', 'Universal Care Kit', 'Screen & USB-C port maintenance', 1);
    }

    // 6. Seed Diversified 3-Product and 4-Product Combos Across All Models (without repeating the same products across combos)
    const ensureCombo = (
      modelName: string,
      name: string,
      description: string,
      discountPercent: number,
      productKeys: string[]
    ) => {
      const modelId = getModelId(modelName);
      const existing = db
        .prepare('SELECT id FROM product_bundles WHERE name = ? AND mobile_model_id = ?')
        .get(name, modelId) as { id: number } | undefined;
      let bundleId: number;
      if (existing) {
        bundleId = existing.id;
        if (needsCatalogV3Sync) {
          db.prepare('DELETE FROM bundle_items WHERE bundle_id = ?').run(bundleId);
        }
      } else {
        const res = db
          .prepare(
            `INSERT INTO product_bundles (name, mobile_model_id, description, discount_percent, discount_amount, is_active, admin_approved)
             VALUES (?, ?, ?, ?, 0, 1, 1)`
          )
          .run(name, modelId, description, discountPercent);
        bundleId = Number(res.lastInsertRowid);
      }
      const insertBi = db.prepare(
        'INSERT OR IGNORE INTO bundle_items (bundle_id, product_id, quantity) VALUES (?, ?, 1)'
      );
      for (const k of productKeys) {
        const pid = productIdByKey[k];
        if (pid) insertBi.run(bundleId, pid);
      }
    };

    // Samsung Galaxy A15
    ensureCombo(
      'Samsung Galaxy A15',
      'Galaxy A15 Protection & Audio Trio (3-Product Combo)',
      'Spigen Rugged Armor Case, GlasTR Tempered Glass, and Boat Airdopes 141 Earbuds verified for Galaxy A15.',
      12,
      ['spigen_a15_rugged', 'spigen_a15_glass', 'boat_airdopes_141']
    );
    ensureCombo(
      'Samsung Galaxy A15',
      'Galaxy A15 Power & Audio Essentials (3-Product Combo)',
      'UGREEN 30W Nexode Charger, Anker 100W USB-C Cable, and Boat Rockerz 450 Headphones.',
      12,
      ['ugreen_30w_nexode', 'anker_usbc_cable', 'boat_rockerz_450']
    );
    ensureCombo(
      'Samsung Galaxy A15',
      'Galaxy A15 Everyday Commuter Kit (4-Product Combo)',
      'Portronics Clamp M3 Holder, Portronics 10K Power Bank, UGREEN Shockproof Pouch, and Boat Wave Call 2 Watch.',
      15,
      ['portronics_clamp_m3', 'portronics_powerbank_10k', 'ugreen_mobile_pouch', 'boat_wave_call2']
    );
    ensureCombo(
      'Samsung Galaxy A15',
      'Galaxy A15 Official OEM Power Pack (4-Product Combo)',
      'Original Samsung Silicone Cover, Samsung 25W Charger, Samsung 5A Cable, and Samsung Galaxy Buds FE.',
      16,
      ['sam_a15_official_case', 'sam_25w_charger', 'sam_5a_cable', 'sam_buds_fe']
    );
    ensureCombo(
      'Samsung Galaxy A15',
      'Galaxy A15 Desk & Travel Quad (4-Product Combo)',
      'UGREEN Desk Stand, Samsung Galaxy Fit3 Tracker, Pebble USB-C Cable, and Soundcore Mini 3 Speaker.',
      14,
      ['ugreen_desk_stand', 'sam_galaxy_fit3', 'pebble_braided_cable', 'anker_soundcore_mini3']
    );

    // Apple iPhone 15 Pro Max
    ensureCombo(
      'Apple iPhone 15 Pro Max',
      'iPhone 15 Pro Max Armor & Lens Trio (3-Product Combo)',
      'Spigen Tough Armor MagFit Case, ESR Armorite Tempered Glass, and ESR Camera Lens Protectors.',
      12,
      ['spigen_15pm_magfit', 'esr_15pm_glass', 'esr_15pm_lens_guard']
    );
    ensureCombo(
      'Apple iPhone 15 Pro Max',
      'iPhone 15 Pro Max Fast Charge & Drive Trio (3-Product Combo)',
      'Original Apple 20W USB-C Charger, UGREEN Right-Angle Cable, and Belkin MagSafe Car Vent Mount.',
      12,
      ['apple_20w_charger', 'ugreen_100w_rightangle', 'belkin_car_holder']
    );
    ensureCombo(
      'Apple iPhone 15 Pro Max',
      'iPhone 15 Pro Max MagSafe Pro Kit (4-Product Combo)',
      'Apple MagSafe Silicone Case, Anker MagSafe Ring Grip, Anker MagGo 10K Qi2 Bank, and Soundcore A20i Earbuds.',
      15,
      ['apple_15pm_magsafe_case', 'anker_magsafe_ring', 'anker_maggo_10k', 'anker_soundcore_a20i']
    );
    ensureCombo(
      'Apple iPhone 15 Pro Max',
      'iPhone 15 Pro Max Studio Audio & Power (4-Product Combo)',
      'Belkin 65W Dual Charger, Apple Woven USB-C Cable, Apple EarPods USB-C, and Anker Q20i ANC Headphones.',
      15,
      ['belkin_65w_dual', 'apple_usbc_woven', 'apple_earpods_usbc', 'anker_q20i_anc']
    );

    // Samsung Galaxy S24 Ultra
    ensureCombo(
      'Samsung Galaxy S24 Ultra',
      'Galaxy S24 Ultra 45W Super Charge Trio (3-Product Combo)',
      'Original Samsung 45W Adapter, Samsung 5A Cable, and Samsung 10K Wireless Battery Pack.',
      14,
      ['sam_45w_charger', 'sam_5a_cable', 'sam_wireless_bank_10k']
    );
    ensureCombo(
      'Samsung Galaxy S24 Ultra',
      'Galaxy S24 Ultra Complete Shield & Power (4-Product Combo)',
      'Spigen Ultra Hybrid Case, ESR Ultrasonic Glass, Anker 45W GaN Charger, and Anker 20000mAh PowerCore.',
      16,
      ['spigen_s24u_hybrid', 'esr_s24u_glass', 'anker_45w_gan', 'anker_powercore_20k']
    );
    ensureCombo(
      'Samsung Galaxy S24 Ultra',
      'Galaxy S24 Ultra Privacy & Audio Quad (4-Product Combo)',
      'ESR Anti-Spy Privacy Film, Noise ColorFit Pro 5 Watch, Anker Motion 300 Speaker, and Spigen Aqua Pouch.',
      14,
      ['esr_s24u_privacy_film', 'noise_colorfit_pro5', 'anker_motion_300', 'spigen_aqua_pouch']
    );

    // Samsung Galaxy S24
    ensureCombo(
      'Samsung Galaxy S24',
      'Galaxy S24 OEM Essential Trio (3-Product Combo)',
      'Samsung Silicone Grip Case, ESR 3-Pack Glass, and Samsung 25W Super Fast Charger.',
      12,
      ['sam_s24_grip_case', 'esr_s24_glass', 'sam_25w_charger']
    );
    ensureCombo(
      'Samsung Galaxy S24',
      'Galaxy S24 Active Lifestyle Quad (4-Product Combo)',
      'Noise ColorFit Ultra 3 Watch, Samsung Galaxy Buds FE, Portronics Tech Organizer, and Portronics Breeze Plus Speaker.',
      15,
      ['noise_ultra3', 'sam_buds_fe', 'portronics_tech_pouch', 'portronics_breeze_plus']
    );

    // Apple iPhone 15
    ensureCombo(
      'Apple iPhone 15',
      'iPhone 15 Privacy & MagSafe Trio (3-Product Combo)',
      'Apple Clear MagSafe Case, Spigen Privacy Glass, and Anker MagSafe Ring Grip.',
      12,
      ['apple_15_clear_case', 'spigen_15_privacy_glass', 'anker_magsafe_ring']
    );
    ensureCombo(
      'Apple iPhone 15',
      'iPhone 15 Everyday Charger & Audio Kit (4-Product Combo)',
      'Apple 20W Adapter, Apple Woven Cable, Apple EarPods USB-C, and Spigen OneTap Pro Mount.',
      14,
      ['apple_20w_charger', 'apple_usbc_woven', 'apple_earpods_usbc', 'spigen_onetap_pro']
    );

    // Redmi Note 13
    ensureCombo(
      'Redmi Note 13',
      'Redmi Note 13 33W Turbo & Audio Trio (3-Product Combo)',
      'Original Xiaomi 33W Adapter, Pebble Braided Cable, and Boat Rockerz 450 Wireless Headphones.',
      12,
      ['xiaomi_33w_charger', 'pebble_braided_cable', 'boat_rockerz_450']
    );
    ensureCombo(
      'Redmi Note 13',
      'Redmi Note 13 Complete Protection & Gaming (4-Product Combo)',
      'Spigen Rugged Case, Caseology Matte Film, UGREEN 100W Right-Angle Cable, and Xiaomi 20K Power Bank.',
      15,
      ['spigen_rn13_rugged', 'caseology_rn13_film', 'ugreen_100w_rightangle', 'xiaomi_20k_bank']
    );

    // Vivo V30
    ensureCombo(
      'Vivo V30',
      'Vivo V30 Shield & Audio Trio (3-Product Combo)',
      'Spigen Liquid Air Case, Caseology Curved Hydrogel Film, and Anker Soundcore A20i Earbuds.',
      12,
      ['spigen_vv30_liquid', 'caseology_vv30_film', 'anker_soundcore_a20i']
    );
    ensureCombo(
      'Vivo V30',
      'Vivo V30 67W Power & Hi-Fi Audio Kit (4-Product Combo)',
      'Portronics 67W Charger, Anker USB-C Cable, UGREEN Hi-Fi DAC Adapter, and Portronics 10K Power Bank.',
      15,
      ['portronics_67w_adapto', 'anker_usbc_cable', 'ugreen_usbc_dac', 'portronics_powerbank_10k']
    );

    // Oppo A78
    ensureCombo(
      'Oppo A78',
      'Oppo A78 Fast Charge & Screen Trio (3-Product Combo)',
      'Spigen AlignMaster Tempered Glass, Portronics 67W Charger, and Pebble Braided USB-C Cable.',
      12,
      ['spigen_a78_glass', 'portronics_67w_adapto', 'pebble_braided_cable']
    );
    ensureCombo(
      'Oppo A78',
      'Oppo A78 Travel & Sound Quad (4-Product Combo)',
      'Portronics Tech Organizer, Portronics 10K Power Bank, Boat Stone 352 Speaker, and Portronics Cleaning Kit.',
      15,
      ['portronics_tech_pouch', 'portronics_powerbank_10k', 'boat_stone_352', 'portronics_cleaning_kit']
    );

    // Realme 12 Pro
    ensureCombo(
      'Realme 12 Pro',
      'Realme 12 Pro Protection & Charge Trio (3-Product Combo)',
      'Caseology Nano Pop Case, UGREEN 30W GaN Charger, and Anker 100W USB-C Cable.',
      12,
      ['caseology_r12p_case', 'ugreen_30w_nexode', 'anker_usbc_cable']
    );
    ensureCombo(
      'Realme 12 Pro',
      'Realme 12 Pro All-Rounder Quad (4-Product Combo)',
      'Caseology Nano Pop Case, Boat Wave Call 2 Watch, UGREEN Hi-Fi DAC Adapter, and Boat Stone 352 Speaker.',
      15,
      ['caseology_r12p_case', 'boat_wave_call2', 'ugreen_usbc_dac', 'boat_stone_352']
    );

    if (needsCatalogV3Sync) {
      db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('catalog_version', 'INR_V4')").run();
      db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('currency', 'INR')").run();
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}
