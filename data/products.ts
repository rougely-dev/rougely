export type Supplier = 'Alibaba' | '1688' | 'AliExpress' | 'Yiwu Market';

export type Competition = 'Low' | 'Medium' | 'High';

export type Momentum = 'Rising' | 'Stable' | 'Falling';

export type Product = {
  id: string;
  asin: string;
  title: string;
  brand: string;
  category: string;
  image: string;
  amazonUrl: string;
  supplier: Supplier;
  supplierSearchUrl: string;
  /** Amazon selling price in USD */
  amazonPrice: number;
  /** wholesale unit cost range from Chinese wholesalers */
  wholesaleLow: number;
  wholesaleHigh: number;
  /** estimated monthly units sold on Amazon */
  monthlySales: number;
  /** best sellers rank in its category */
  salesRank: number;
  /** rank improvement over last 30 days (positive = climbing) */
  rankChange: number;
  /** % unit sales growth over last 30 days */
  salesGrowth: number;
  momentum: Momentum;
  competition: Competition;
  /** number of sellers/competing listings */
  competitorCount: number;
  rating: number;
  reviewCount: number;
  /** estimated FBA fulfilment fee in USD */
  fbaFee: number;
  /** product weight in kg (used for shipping estimate) */
  weightKg: number;
  /** monthly demand seasonality score 0-100, higher = steadier demand */
  demandStability: number;
  /** tags */
  tags: string[];
  notes: string;
};

export const CATEGORIES = [
  'Home & Kitchen',
  'Pet Supplies',
  'Sports & Outdoors',
  'Beauty & Health',
  'Office Products',
  'Automotive',
  'Tools & Home Improvement',
  'Kitchen Gadgets',
];

export const PRODUCTS: Product[] = [
  {
    id: 'p1',
    asin: 'B0CT7V8X2K',
    title: 'Magnetic LED Strip Lights 32ft, 16 Color RGB Bluetooth App Control',
    brand: 'Govee',
    category: 'Home & Kitchen',
    image:
      'https://images.pexels.com/photos/10359579/pexels-photo-10359579.jpeg?auto=compress&cs=tinysrgb&w=600',
    amazonUrl: 'https://www.amazon.com/dp/B0CT7V8X2K',
    supplier: 'Alibaba',
    supplierSearchUrl:
      'https://www.alibaba.com/trade/search?SearchText=magnetic+led+strip+lights+bluetooth+app',
    amazonPrice: 39.99,
    wholesaleLow: 6.4,
    wholesaleHigh: 9.8,
    monthlySales: 8200,
    salesRank: 118,
    rankChange: -64,
    salesGrowth: 142,
    momentum: 'Rising',
    competition: 'Medium',
    competitorCount: 38,
    rating: 4.4,
    reviewCount: 12480,
    fbaFee: 5.1,
    weightKg: 0.65,
    demandStability: 78,
    tags: ['trending', 'smart home', 'high margin'],
    notes: 'Bluetooth app versions are outperforming simple IR strips by a wide margin.',
  },
  {
    id: 'p2',
    asin: 'B0BQR7XK91',
    title: 'Self-Cleaning Squeeze Mop with Rotating Head, 2-Mode Floor Mop',
    brand: 'Turbo%',
    category: 'Home & Kitchen',
    image:
      'https://images.pexels.com/photos/4239016/pexels-photo-4239016.jpeg?auto=compress&cs=tinysrgb&w=600',
    amazonUrl: 'https://www.amazon.com/dp/B0BQR7XK91',
    supplier: '1688',
    supplierSearchUrl:
      'https://s.1688.com/selloffer/offer_search.htm?keywords=%E8%87%AA%E5%8A%A8%E6%89%AB%E6%9D%9F',
    amazonPrice: 29.99,
    wholesaleLow: 7.2,
    wholesaleHigh: 11.5,
    monthlySales: 5400,
    salesRank: 96,
    rankChange: -48,
    salesGrowth: 118,
    momentum: 'Rising',
    competition: 'Low',
    competitorCount: 17,
    rating: 4.6,
    reviewCount: 8210,
    fbaFee: 7.4,
    weightKg: 1.4,
    demandStability: 71,
    tags: ['tiktok viral', 'low competition'],
    notes: 'Video-cleaning demos are driving a sustained rank climb since last month.',
  },
  {
    id: 'p3',
    asin: 'B0D5ZK1PL4',
    title: 'Portable Neck Fan Bladeless, 18H Battery, 3 Speeds',
    brand: 'Uraner',
    category: 'Sports & Outdoors',
    image:
      'https://images.pexels.com/photos/5837449/pexels-photo-5837449.jpeg?auto=compress&cs=tinysrgb&w=600',
    amazonUrl: 'https://www.amazon.com/dp/B0D5ZK1PL4',
    supplier: 'Alibaba',
    supplierSearchUrl:
      'https://www.alibaba.com/trade/search?SearchText=bladeless+neck+fan+rechargeable',
    amazonPrice: 24.99,
    wholesaleLow: 4.9,
    wholesaleHigh: 7.2,
    monthlySales: 9600,
    salesRank: 64,
    rankChange: -52,
    salesGrowth: 96,
    momentum: 'Rising',
    competition: 'High',
    competitorCount: 71,
    rating: 4.3,
    reviewCount: 21300,
    fbaFee: 5.4,
    weightKg: 0.28,
    demandStability: 55,
    tags: ['summer seasonal', 'fast mover'],
    notes: 'Seasonally peaking; margin erodes quickly if launched after mid-June.',
  },
  {
    id: 'p4',
    asin: 'B0BHV3MNZ8',
    title: 'Silicone Pet Slow Feeder Bowl, Anti-Gulping Puzzle Bowl',
    brand: 'Neater',
    category: 'Pet Supplies',
    image:
      'https://images.pexels.com/photos/5731866/pexels-photo-5731866.jpeg?auto=compress&cs=tinysrgb&w=600',
    amazonUrl: 'https://www.amazon.com/dp/B0BHV3MNZ8',
    supplier: '1688',
    supplierSearchUrl:
      'https://s.1688.com/selloffer/offer_search.htm?keywords=%E5%AE%A0%E7%89%A9%E6%85%A2%E9%A3%9F%E7%9A%84',
    amazonPrice: 16.99,
    wholesaleLow: 1.6,
    wholesaleHigh: 2.9,
    monthlySales: 11200,
    salesRank: 42,
    rankChange: -31,
    salesGrowth: 74,
    momentum: 'Rising',
    competition: 'Low',
    competitorCount: 12,
    rating: 4.5,
    reviewCount: 15400,
    fbaFee: 4.1,
    weightKg: 0.22,
    demandStability: 88,
    tags: ['steady demand', 'low competition'],
    notes: 'Evergreen category with flat competitor count and heavy repeat purchases.',
  },
  {
    id: 'p5',
    asin: 'B0C7T2LMQD',
    title: 'Under-Sink Leakage Protection Mat, Water Absorbent Tray',
    brand: 'Folor',
    category: 'Tools & Home Improvement',
    image:
      'https://images.pexels.com/photos/6195349/pexels-photo-6195349.jpeg?auto=compress&cs=tinysrgb&w=600',
    amazonUrl: 'https://www.amazon.com/dp/B0C7T2LMQD',
    supplier: 'Alibaba',
    supplierSearchUrl:
      'https://www.alibaba.com/trade/search?SearchText=under+sink+leak+protection+mat',
    amazonPrice: 21.99,
    wholesaleLow: 3.1,
    wholesaleHigh: 4.9,
    monthlySales: 4300,
    salesRank: 210,
    rankChange: -88,
    salesGrowth: 63,
    momentum: 'Rising',
    competition: 'Low',
    competitorCount: 9,
    rating: 4.7,
    reviewCount: 3180,
    fbaFee: 4.6,
    weightKg: 0.4,
    demandStability: 84,
    tags: ['problem-solution', 'low competition'],
    notes: 'Latest BSR data shows the fastest relative rank jump in the sample set.',
  },
  {
    id: 'p6',
    asin: 'B0CX9QT6FR',
    title: 'Dual Lens Dash Cam 4K Front Rear, Night Vision, Parking Mode',
    brand: 'Vantrue',
    category: 'Automotive',
    image:
      'https://images.pexels.com/photos/3806288/pexels-photo-3806288.jpeg?auto=compress&cs=tinysrgb&w=600',
    amazonUrl: 'https://www.amazon.com/dp/B0CX9QT6FR',
    supplier: 'Alibaba',
    supplierSearchUrl:
      'https://www.alibaba.com/trade/search?SearchText=4k+dual+ lens+dash+cam+front+rear',
    amazonPrice: 89.99,
    wholesaleLow: 21.5,
    wholesaleHigh: 29.0,
    monthlySales: 3100,
    salesRank: 305,
    rankChange: -27,
    salesGrowth: 51,
    momentum: 'Rising',
    competition: 'Medium',
    competitorCount: 44,
    rating: 4.4,
    reviewCount: 9760,
    fbaFee: 9.2,
    weightKg: 0.85,
    demandStability: 81,
    tags: ['high ticket', 'bundleable'],
    notes: 'Pair with a hardwire kit for a higher AOV; watch 3M adhesive complaints in reviews.',
  },
  {
    id: 'p7',
    asin: 'B0BHZ5QP1D',
    title: 'Electric Heated Gloves for Men & Women, Rechargeable 3 Heat Levels',
    brand: 'Aigot',
    category: 'Sports & Outdoors',
    image:
      'https://images.pexels.com/photos/4492121/pexels-photo-4492121.jpeg?auto=compress&cs=tinysrgb&w=600',
    amazonUrl: 'https://www.amazon.com/dp/B0BHZ5QP1D',
    supplier: 'Yiwu Market',
    supplierSearchUrl:
      'https://www.alibaba.com/trade/search?SearchText=rechargeable+heated+gloves',
    amazonPrice: 45.99,
    wholesaleLow: 8.8,
    wholesaleHigh: 13.2,
    monthlySales: 2600,
    salesRank: 188,
    rankChange: 22,
    salesGrowth: 12,
    momentum: 'Stable',
    competition: 'Low',
    competitorCount: 15,
    rating: 4.2,
    reviewCount: 2410,
    fbaFee: 6.3,
    weightKg: 0.5,
    demandStability: 62,
    tags: ['winter niche'],
    notes: 'Demand is Q4-weighted; not a great fit for a spring launch.',
  },
  {
    id: 'p8',
    asin: 'B0D2K8VB3N',
    title: 'Cable Management Box, 2 Pack Under Desk Cable Tray Organizer',
    brand: 'Ygnefie',
    category: 'Office Products',
    image:
      'https://images.pexels.com/photos/5082566/pexels-photo-5082566.jpeg?auto=compress&cs=tinysrgb&w=600',
    amazonUrl: 'https://www.amazon.com/dp/B0D2K8VB3N',
    supplier: '1688',
    supplierSearchUrl:
      'https://s.1688.com/selloffer/offer_search.htm?keywords=%E7%BA%BF%E6%A2%9D%E6%94%B6%E7%BA%BF%E7%AE%B1',
    amazonPrice: 19.99,
    wholesaleLow: 2.8,
    wholesaleHigh: 4.4,
    monthlySales: 6700,
    salesRank: 133,
    rankChange: -19,
    salesGrowth: 38,
    momentum: 'Stable',
    competition: 'Low',
    competitorCount: 21,
    rating: 4.5,
    reviewCount: 5890,
    fbaFee: 4.8,
    weightKg: 0.3,
    demandStability: 86,
    tags: ['work from home', 'bundleable'],
    notes: 'Sold well in multi-packs; unit economics improve if you bundle 2 units.',
  },
  {
    id: 'p9',
    asin: 'B0C1V7NH5K',
    title: 'Facial Cleansing Brush, Silicone Sonic Face Scrubber IPX7',
    brand: 'Vevor',
    category: 'Beauty & Health',
    image:
      'https://images.pexels.com/photos/3993305/pexels-photo-3993305.jpeg?auto=compress&cs=tinysrgb&w=600',
    amazonUrl: 'https://www.amazon.com/dp/B0C1V7NH5K',
    supplier: 'Alibaba',
    supplierSearchUrl:
      'https://www.alibaba.com/trade/search?SearchText=silicone+sonic+face+cleansing+brush',
    amazonPrice: 18.99,
    wholesaleLow: 2.4,
    wholesaleHigh: 3.9,
    monthlySales: 3900,
    salesRank: 262,
    rankChange: 14,
    salesGrowth: -8,
    momentum: 'Falling',
    competition: 'High',
    competitorCount: 88,
    rating: 4.0,
    reviewCount: 11200,
    fbaFee: 4.3,
    weightKg: 0.2,
    demandStability: 49,
    tags: ['crowded', 'declining'],
    notes: 'Rank is slipping and competitor count jumped 40% in 60 days.',
  },
  {
    id: 'p10',
    asin: 'B0BQ8XT4LW',
    title: '2 Pack Silicone Cutting Mats with Measurements, Flexible Chopping Board',
    brand: 'Yopidyl',
    category: 'Kitchen Gadgets',
    image:
      'https://images.pexels.com/photos/6999534/pexels-photo-6999534.jpeg?auto=compress&cs=tinysrgb&w=600',
    amazonUrl: 'https://www.amazon.com/dp/B0BQ8XT4LW',
    supplier: '1688',
    supplierSearchUrl:
      'https://s.1688.com/selloffer/offer_search.htm?keywords=%E6%9A%91%E8%87%A4%E6%88%AA%E5%88%87%E7%89%8C',
    amazonPrice: 14.99,
    wholesaleLow: 1.9,
    wholesaleHigh: 3.2,
    monthlySales: 4900,
    salesRank: 178,
    rankChange: -9,
    salesGrowth: 22,
    momentum: 'Stable',
    competition: 'Medium',
    competitorCount: 33,
    rating: 4.4,
    reviewCount: 7420,
    fbaFee: 4.0,
    weightKg: 0.35,
    demandStability: 80,
    tags: ['kitchen', 'bundleable'],
    notes: 'Two-pack anchor price keeps the marketplace stable; margins are thin but reliable.',
  },
  {
    id: 'p11',
    asin: 'B0D9N2RK6V',
    title: 'Magnetic Levitating LED Desk Lamp, RGB Ambient Light for Gaming',
    brand: 'Ottoni',
    category: 'Home & Kitchen',
    image:
      'https://images.pexels.com/photos/1112598/pexels-photo-1112598.jpeg?auto=compress&cs=tinysrgb&w=600',
    amazonUrl: 'https://www.amazon.com/dp/B0D9N2RK6V',
    supplier: 'AliExpress',
    supplierSearchUrl:
      'https://www.aliexpress.com/w/wholesale-magnetic-levitating-lamp.html',
    amazonPrice: 34.99,
    wholesaleLow: 9.6,
    wholesaleHigh: 14.5,
    monthlySales: 2900,
    salesRank: 341,
    rankChange: -42,
    salesGrowth: 57,
    momentum: 'Rising',
    competition: 'Low',
    competitorCount: 19,
    rating: 4.6,
    reviewCount: 2140,
    fbaFee: 6.8,
    weightKg: 0.9,
    demandStability: 73,
    tags: ['new trend', 'rising fast'],
    notes: 'New listing, thin review moat. Land the inventory before competition notices.',
  },
  {
    id: 'p12',
    asin: 'B0CH4ZT9MB',
    title: 'Portable Blender for Smoothies, USB-C Personal Blender Bottle',
    brand: 'BlendJet',
    category: 'Kitchen Gadgets',
    image:
      'https://images.pexels.com/photos/4110251/pexels-photo-4110251.jpeg?auto=compress&cs=tinysrgb&w=600',
    amazonUrl: 'https://www.amazon.com/dp/B0CH4ZT9MB',
    supplier: 'Alibaba',
    supplierSearchUrl:
      'https://www.alibaba.com/trade/search?SearchText=portable+blender+usb+c+bottle',
    amazonPrice: 25.99,
    wholesaleLow: 5.5,
    wholesaleHigh: 8.2,
    monthlySales: 2200,
    salesRank: 520,
    rankChange: 33,
    salesGrowth: -14,
    momentum: 'Falling',
    competition: 'Medium',
    competitorCount: 41,
    rating: 4.1,
    reviewCount: 6680,
    fbaFee: 6.1,
    weightKg: 0.55,
    demandStability: 58,
    tags: ['declining', 'battery risk'],
    notes: 'Li-ion shipping and returns make landed cost higher than the quote suggests.',
  },
];

export const COMPETITION_SCORE: Record<Competition, number> = {
  Low: 20,
  Medium: 55,
  High: 85,
};
