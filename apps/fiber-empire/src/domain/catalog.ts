/** Prices, rates and texts of the original Fiber Empire. */

/** Each purchase raises the price of the next one of its kind. */
export const costGrowth = 1.15;

/** Bought with fiber; each one makes `baseOutput` fiber per second. */
export const producers = [
  {
    id: "sheep",
    name: "Sheep",
    description: "A fluffy friend. Produces a small amount of fiber.",
    baseCost: 15,
    baseOutput: 0.1,
  },
  {
    id: "alpaca",
    name: "Alpaca",
    description: "Softer, fancier fleece. Produces more fiber.",
    baseCost: 100,
    baseOutput: 0.5,
  },
  {
    id: "spinning-wheel",
    name: "Spinning Wheel",
    description: "Turns raw fleece into usable fiber faster.",
    baseCost: 500,
    baseOutput: 2,
  },
  {
    id: "yarn-shop",
    name: "Yarn Shop",
    description: "A cozy storefront that generates fiber steadily.",
    baseCost: 3000,
    baseOutput: 10,
  },
  {
    id: "fiber-farm",
    name: "Fiber Farm",
    description: "A whole pasture of fiber animals.",
    baseCost: 20000,
    baseOutput: 50,
  },
  {
    id: "fiber-mill",
    name: "Fiber Mill",
    description: "Industrial-scale fiber processing.",
    baseCost: 150000,
    baseOutput: 250,
  },
] as const;

/** Bought with fiber; each one makes `baseOutput` stitches per second. */
export const projects = [
  {
    id: "granny-square",
    name: "Granny Square",
    description: "A simple crochet square.",
    baseCost: 50,
    baseOutput: 0.2,
  },
  { id: "scarf", name: "Scarf", description: "A warm, cozy scarf.", baseCost: 300, baseOutput: 1 },
  {
    id: "beanie",
    name: "Beanie",
    description: "A cute knitted hat.",
    baseCost: 1500,
    baseOutput: 4,
  },
  {
    id: "sweater",
    name: "Sweater",
    description: "A chunky knit pullover.",
    baseCost: 10000,
    baseOutput: 20,
  },
  {
    id: "blanket",
    name: "Blanket",
    description: "A massive crochet blanket.",
    baseCost: 75000,
    baseOutput: 100,
  },
  {
    id: "tapestry",
    name: "Tapestry",
    description: "A woven masterpiece.",
    baseCost: 500000,
    baseOutput: 500,
  },
] as const;

export type ProducerId = (typeof producers)[number]["id"];

export type ProjectId = (typeof projects)[number]["id"];

export type Upgrade = {
  id: string;
  name: string;
  description: string;
  cost: number;
  target: "click" | "fiber" | "stitches" | "all";
  factor: number;
};

/** One-time purchases, bought with stitches. "all" excludes fiber per click. */
export const upgrades: readonly Upgrade[] = [
  {
    id: "sharp-shears",
    name: "Sharp Shears",
    description: "Better tools for gathering. 2x fiber per click.",
    cost: 50,
    target: "click",
    factor: 2,
  },
  {
    id: "premium-feed",
    name: "Premium Feed",
    description: "Happy animals, better fiber. 2x fiber production.",
    cost: 200,
    target: "fiber",
    factor: 2,
  },
  {
    id: "ergonomic-hooks",
    name: "Ergonomic Hooks",
    description: "Comfortable crafting. 2x stitch production.",
    cost: 500,
    target: "stitches",
    factor: 2,
  },
  {
    id: "pattern-book",
    name: "Pattern Book",
    description: "A library of patterns. 2x stitch production.",
    cost: 1_500,
    target: "stitches",
    factor: 2,
  },
  {
    id: "golden-needles",
    name: "Golden Needles",
    description: "Legendary tools. 1.5x all production.",
    cost: 5_000,
    target: "all",
    factor: 1.5,
  },
  {
    id: "silken-touch",
    name: "Silken Touch",
    description: "Masterful hands. 5x fiber per click.",
    cost: 15_000,
    target: "click",
    factor: 5,
  },
  {
    id: "master-spinner",
    name: "Master Spinner",
    description: "Ancient spinning technique. 3x fiber production.",
    cost: 50_000,
    target: "fiber",
    factor: 3,
  },
  {
    id: "merino-blend",
    name: "Merino Blend",
    description: "Premium wool blend. 3x stitch production.",
    cost: 100_000,
    target: "stitches",
    factor: 3,
  },
  {
    id: "turbo-carder",
    name: "Turbo Carder",
    description: "High-speed fiber carding machine. 5x fiber production.",
    cost: 250_000,
    target: "fiber",
    factor: 5,
  },
  {
    id: "diamond-hook",
    name: "Diamond Hook",
    description: "A crochet hook that never dulls. 10x fiber per click.",
    cost: 500_000,
    target: "click",
    factor: 10,
  },
  {
    id: "artisan-dyes",
    name: "Artisan Dyes",
    description: "Hand-mixed dyes that inspire crafters. 2x all production.",
    cost: 1_000_000,
    target: "all",
    factor: 2,
  },
  {
    id: "enchanted-loom",
    name: "Enchanted Loom",
    description: "A loom woven from moonlight. 5x stitch production.",
    cost: 2_500_000,
    target: "stitches",
    factor: 5,
  },
  {
    id: "industrial-shears",
    name: "Industrial Shears",
    description: "Shears forged from stardust. 25x fiber per click.",
    cost: 5_000_000,
    target: "click",
    factor: 25,
  },
  {
    id: "angora-revolution",
    name: "Angora Revolution",
    description: "The softest fiber known. 5x fiber production.",
    cost: 10_000_000,
    target: "fiber",
    factor: 5,
  },
  {
    id: "celestial-thread",
    name: "Celestial Thread",
    description: "Thread spun from starlight. 3x all production.",
    cost: 25_000_000,
    target: "all",
    factor: 3,
  },
  {
    id: "cosmic-yarn",
    name: "Cosmic Yarn",
    description: "Yarn that transcends dimensions. 10x fiber production.",
    cost: 75_000_000,
    target: "fiber",
    factor: 10,
  },
  {
    id: "stitch-singularity",
    name: "Stitch Singularity",
    description: "Every stitch creates ten more. 10x stitch production.",
    cost: 150_000_000,
    target: "stitches",
    factor: 10,
  },
  {
    id: "infinite-bobbin",
    name: "Infinite Bobbin",
    description: "A bobbin that never runs out. 5x all production.",
    cost: 400_000_000,
    target: "all",
    factor: 5,
  },
  {
    id: "fiber-ascension",
    name: "Fiber Ascension",
    description: "Your touch turns air into fiber. 50x fiber per click.",
    cost: 1_000_000_000,
    target: "click",
    factor: 50,
  },
  {
    id: "the-grand-pattern",
    name: "The Grand Pattern",
    description: "The pattern that weaves the universe. 10x all production.",
    cost: 2_500_000_000,
    target: "all",
    factor: 10,
  },
];

export type Goal =
  | {
      kind: "total-fiber" | "total-stitches" | "clicks" | "producer-types" | "project-types";
      target: number;
    }
  | { kind: "producer"; item: ProducerId; target: number }
  | { kind: "project"; item: ProjectId; target: number };

export type Achievement = { id: string; name: string; description: string; goal: Goal };

export const achievements: readonly Achievement[] = [
  {
    id: "first-fiber",
    name: "First Fiber",
    description: "Gather your very first fiber.",
    goal: { kind: "total-fiber", target: 1 },
  },
  {
    id: "getting-started",
    name: "Getting Started",
    description: "100 fiber gathered!",
    goal: { kind: "total-fiber", target: 100 },
  },
  {
    id: "fiber-enthusiast",
    name: "Fiber Enthusiast",
    description: "10,000 fiber and counting.",
    goal: { kind: "total-fiber", target: 10000 },
  },
  {
    id: "fiber-baron",
    name: "Fiber Baron",
    description: "A million fibers! You're an empire.",
    goal: { kind: "total-fiber", target: 1000000 },
  },
  {
    id: "fiber-tycoon",
    name: "Fiber Tycoon",
    description: "100 million fibers. Drowning in fluff.",
    goal: { kind: "total-fiber", target: 100000000 },
  },
  {
    id: "fiber-legend",
    name: "Fiber Legend",
    description: "10 billion fibers. The world is your yarn ball.",
    goal: { kind: "total-fiber", target: 10000000000 },
  },
  {
    id: "first-stitch",
    name: "First Stitch",
    description: "Your first stitch. Every masterpiece starts here.",
    goal: { kind: "total-stitches", target: 1 },
  },
  {
    id: "crafty",
    name: "Crafty",
    description: "100 stitches made.",
    goal: { kind: "total-stitches", target: 100 },
  },
  {
    id: "stitch-wizard",
    name: "Stitch Wizard",
    description: "10,000 stitches! Pure magic.",
    goal: { kind: "total-stitches", target: 10000 },
  },
  {
    id: "stitch-master",
    name: "Stitch Master",
    description: "A million stitches. Your fingers are legendary.",
    goal: { kind: "total-stitches", target: 1000000 },
  },
  {
    id: "stitch-legend",
    name: "Stitch Legend",
    description: "100 million stitches. A tapestry of dedication.",
    goal: { kind: "total-stitches", target: 100000000 },
  },
  {
    id: "click-click",
    name: "Click Click",
    description: "10 clicks. Getting the hang of it.",
    goal: { kind: "clicks", target: 10 },
  },
  {
    id: "clicker-pro",
    name: "Clicker Pro",
    description: "100 clicks. Dedicated gatherer!",
    goal: { kind: "clicks", target: 100 },
  },
  {
    id: "carpal-tunnel",
    name: "Carpal Tunnel",
    description: "1,000 clicks. Take a break maybe?",
    goal: { kind: "clicks", target: 1000 },
  },
  {
    id: "click-maniac",
    name: "Click Maniac",
    description: "10,000 clicks. Unstoppable!",
    goal: { kind: "clicks", target: 10000 },
  },
  {
    id: "click-legend",
    name: "Click Legend",
    description: "100,000 clicks. Your mouse fears you.",
    goal: { kind: "clicks", target: 100000 },
  },
  {
    id: "first-flock",
    name: "First Flock",
    description: "Buy your first sheep.",
    goal: { kind: "producer", item: "sheep", target: 1 },
  },
  {
    id: "shepherd",
    name: "Shepherd",
    description: "10 sheep! You're a proper shepherd.",
    goal: { kind: "producer", item: "sheep", target: 10 },
  },
  {
    id: "sheep-ranch",
    name: "Sheep Ranch",
    description: "25 sheep roaming the fields.",
    goal: { kind: "producer", item: "sheep", target: 25 },
  },
  {
    id: "sheep-empire",
    name: "Sheep Empire",
    description: "50 sheep! The hills are alive with bleating.",
    goal: { kind: "producer", item: "sheep", target: 50 },
  },
  {
    id: "sheep-legend",
    name: "Sheep Legend",
    description: "100 sheep. You are the wool whisperer.",
    goal: { kind: "producer", item: "sheep", target: 100 },
  },
  {
    id: "alpaca-friend",
    name: "Alpaca Friend",
    description: "Get your first alpaca.",
    goal: { kind: "producer", item: "alpaca", target: 1 },
  },
  {
    id: "alpaca-herd",
    name: "Alpaca Herd",
    description: "10 alpacas! So fluffy.",
    goal: { kind: "producer", item: "alpaca", target: 10 },
  },
  {
    id: "alpaca-ranch",
    name: "Alpaca Ranch",
    description: "25 alpacas grazing peacefully.",
    goal: { kind: "producer", item: "alpaca", target: 25 },
  },
  {
    id: "alpaca-empire",
    name: "Alpaca Empire",
    description: "50 alpacas. Peak fluffiness achieved.",
    goal: { kind: "producer", item: "alpaca", target: 50 },
  },
  {
    id: "spinning-novice",
    name: "Spinning Novice",
    description: "Your first spinning wheel!",
    goal: { kind: "producer", item: "spinning-wheel", target: 1 },
  },
  {
    id: "spinning-master",
    name: "Spinning Master",
    description: "10 spinning wheels whirring away.",
    goal: { kind: "producer", item: "spinning-wheel", target: 10 },
  },
  {
    id: "spinning-empire",
    name: "Spinning Empire",
    description: "25 wheels. A symphony of spinning.",
    goal: { kind: "producer", item: "spinning-wheel", target: 25 },
  },
  {
    id: "shop-owner",
    name: "Shop Owner",
    description: "Open your first yarn shop!",
    goal: { kind: "producer", item: "yarn-shop", target: 1 },
  },
  {
    id: "shop-chain",
    name: "Shop Chain",
    description: "10 yarn shops across the land.",
    goal: { kind: "producer", item: "yarn-shop", target: 10 },
  },
  {
    id: "yarn-mogul",
    name: "Yarn Mogul",
    description: "25 shops. Yarn on every corner.",
    goal: { kind: "producer", item: "yarn-shop", target: 25 },
  },
  {
    id: "farm-founder",
    name: "Farm Founder",
    description: "Your first fiber farm!",
    goal: { kind: "producer", item: "fiber-farm", target: 1 },
  },
  {
    id: "farm-tycoon",
    name: "Farm Tycoon",
    description: "10 fiber farms. Rolling green pastures.",
    goal: { kind: "producer", item: "fiber-farm", target: 10 },
  },
  {
    id: "farm-empire",
    name: "Farm Empire",
    description: "25 farms. A countryside empire.",
    goal: { kind: "producer", item: "fiber-farm", target: 25 },
  },
  {
    id: "mill-builder",
    name: "Mill Builder",
    description: "Build your first fiber mill!",
    goal: { kind: "producer", item: "fiber-mill", target: 1 },
  },
  {
    id: "mill-tycoon",
    name: "Mill Tycoon",
    description: "10 mills humming with production.",
    goal: { kind: "producer", item: "fiber-mill", target: 10 },
  },
  {
    id: "mill-empire",
    name: "Mill Empire",
    description: "25 mills. Industrial fiber dominance.",
    goal: { kind: "producer", item: "fiber-mill", target: 25 },
  },
  {
    id: "diversified",
    name: "Diversified",
    description: "Own at least 3 different types of producers.",
    goal: { kind: "producer-types", target: 3 },
  },
  {
    id: "full-barn",
    name: "Full Barn",
    description: "Own every type of producer!",
    goal: { kind: "producer-types", target: 6 },
  },
  {
    id: "first-project",
    name: "First Project",
    description: "Start your first craft project.",
    goal: { kind: "project-types", target: 1 },
  },
  {
    id: "pattern-collector",
    name: "Pattern Collector",
    description: "Have 3 different types of projects.",
    goal: { kind: "project-types", target: 3 },
  },
  {
    id: "master-crafter",
    name: "Master Crafter",
    description: "Own every type of craft project!",
    goal: { kind: "project-types", target: 6 },
  },
  {
    id: "granny-crafter",
    name: "Granny Crafter",
    description: "10 granny squares! A colorful collection.",
    goal: { kind: "project", item: "granny-square", target: 10 },
  },
  {
    id: "granny-master",
    name: "Granny Master",
    description: "50 granny squares. Time for a blanket?",
    goal: { kind: "project", item: "granny-square", target: 50 },
  },
  {
    id: "scarf-knitter",
    name: "Scarf Knitter",
    description: "10 scarves. Everyone stays warm!",
    goal: { kind: "project", item: "scarf", target: 10 },
  },
  {
    id: "scarf-master",
    name: "Scarf Master",
    description: "50 scarves! A mountain of coziness.",
    goal: { kind: "project", item: "scarf", target: 50 },
  },
  {
    id: "beanie-maker",
    name: "Beanie Maker",
    description: "10 beanies. Hats for everyone!",
    goal: { kind: "project", item: "beanie", target: 10 },
  },
  {
    id: "beanie-master",
    name: "Beanie Master",
    description: "25 beanies. A hat for every head.",
    goal: { kind: "project", item: "beanie", target: 25 },
  },
  {
    id: "sweater-knitter",
    name: "Sweater Knitter",
    description: "10 sweaters. Chunky knit heaven.",
    goal: { kind: "project", item: "sweater", target: 10 },
  },
  {
    id: "sweater-master",
    name: "Sweater Master",
    description: "25 sweaters. Fashion icon!",
    goal: { kind: "project", item: "sweater", target: 25 },
  },
  {
    id: "blanket-crafter",
    name: "Blanket Crafter",
    description: "10 blankets. Maximum coziness.",
    goal: { kind: "project", item: "blanket", target: 10 },
  },
  {
    id: "blanket-master",
    name: "Blanket Master",
    description: "25 blankets. The whole town is snug.",
    goal: { kind: "project", item: "blanket", target: 25 },
  },
  {
    id: "tapestry-weaver",
    name: "Tapestry Weaver",
    description: "Your first tapestry. A work of art!",
    goal: { kind: "project", item: "tapestry", target: 1 },
  },
  {
    id: "tapestry-artisan",
    name: "Tapestry Artisan",
    description: "10 tapestries. Your gallery grows.",
    goal: { kind: "project", item: "tapestry", target: 10 },
  },
  {
    id: "tapestry-master",
    name: "Tapestry Master",
    description: "25 tapestries. A true artisan.",
    goal: { kind: "project", item: "tapestry", target: 25 },
  },
  {
    id: "tapestry-legend",
    name: "Tapestry Legend",
    description: "50 tapestries! Museums call for your work.",
    goal: { kind: "project", item: "tapestry", target: 50 },
  },
  {
    id: "tapestry-empire",
    name: "Tapestry Empire",
    description: "100 tapestries. An unmatched legacy of woven art.",
    goal: { kind: "project", item: "tapestry", target: 100 },
  },
];
