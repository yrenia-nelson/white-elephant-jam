/**
 * Gift icons. The giver picks one when adding their gift (our guess is pre-selected); it stays hidden
 * until the gift is opened, like the description. Shared so the Worker can validate picks.
 */
export const MYSTERY_ICON = "🎁";

export const GIFT_ICONS: ReadonlyArray<readonly [emoji: string, label: string]> = [
    [MYSTERY_ICON, "Keep it a mystery"],
    ["💳", "Gift card or cash"],
    ["🎟️", "Tickets or scratch-offs"],
    ["🎲", "Board or card game"],
    ["🧩", "Puzzle"],
    ["🎮", "Video game"],
    ["🧱", "Building set"],
    ["🧸", "Toy or plush"],
    ["📚", "Book"],
    ["🎧", "Headphones or speaker"],
    ["🔌", "Gadget"],
    ["📷", "Camera or photo"],
    ["🕯️", "Candle"],
    ["🧴", "Bath and self-care"],
    ["💅", "Beauty"],
    ["💎", "Jewelry"],
    ["🧦", "Socks"],
    ["🧣", "Cozy wear"],
    ["🏠", "Home"],
    ["💡", "Lights"],
    ["🪴", "Plant"],
    ["☕", "Coffee or tea"],
    ["🥤", "Tumbler or bottle"],
    ["🍷", "Drinks"],
    ["🍫", "Sweets and snacks"],
    ["🌶️", "Spicy"],
    ["🍳", "Kitchen"],
    ["🏀", "Sports and outdoors"],
    ["🐾", "Pets"],
    ["🎨", "Arts and crafts"],
    ["🎄", "Holiday decor"],
    ["😂", "Gag gift"],
];

const ICON_SET = new Set(GIFT_ICONS.map(([emoji]) => emoji));

/** A valid icon, or "" (meaning: show our guess). */
export function sanitizeGiftIcon(raw: unknown): string {
    return typeof raw === "string" && ICON_SET.has(raw) ? raw : "";
}

/**
 * Our best guess from the description. Whole words only (so "that" isn't a hat and "smart" isn't art),
 * more specific rules first. Anything we don't recognize gets the plain mystery gift, never a random icon.
 */
const RULES: Array<[RegExp, string]> = [
    [/\b(gift ?cards?|gc|e-?gift|cash|money|\$\s?\d+|venmo|visa card|amazon card|target card|starbucks card|giftcard)\b/i, "💳"],
    [/\b(scratch[- ]?offs?|lottery|lotto|tickets?)\b/i, "🎟️"],
    [/\b(lego|legos|duplo|k'?nex|building set|model kit)\b/i, "🧱"],
    [/\b(board ?games?|card games?|catan|uno|jenga|monopoly|scrabble|cards against humanity|exploding kittens|codenames|dice|game night|chess|checkers|poker)\b/i, "🎲"],
    [/\b(puzzles?|jigsaw|rubik'?s)\b/i, "🧩"],
    [/\b(video ?games?|switch|xbox|playstation|ps5|ps4|nintendo|steam|controller|console)\b/i, "🎮"],
    [/\b(air ?pods|headphones?|earbuds?|speakers?|bluetooth speaker|karaoke|microphone|vinyl|records?|spotify)\b/i, "🎧"],
    [/\b(kindle|books?|novel|cookbook|journal|notebook|comics?|manga)\b/i, "📚"],
    [/\b(squishmallows?|plush(ie)?|teddy|stuffed animal|funko( pop)?|nerf|toys?|fidget|slime|yo-?yo)\b/i, "🧸"],
    [/\b(candles?|wax melts?|diffuser|incense)\b/i, "🕯️"],
    [/\b(bath ?(bombs?|salts?)?|body works|lotion|soap|spa|face ?masks?|skincare|cologne|perfume|shower)\b/i, "🧴"],
    [/\b(nail polish|makeup|lipstick|lip gloss|mascara|beauty|hair|curling|sephora|ulta)\b/i, "💅"],
    [/\b(jewelry|jewellery|earrings?|necklaces?|bracelets?|rings?|watch)\b/i, "💎"],
    [/\b(socks?)\b/i, "🧦"],
    [/\b(blankets?|throw|slippers?|robe|hoodie|sweaters?|scarf|scarves|beanie|hats?|gloves|mittens|hand warmers?|pajamas|pjs|onesie)\b/i, "🧣"],
    [/\b(stanley|yeti|tumblers?|water bottle|hydro ?flask|owala|thermos)\b/i, "🥤"],
    [/\b(mugs?|coffee|espresso|tea|teapot|latte|matcha|french press)\b/i, "☕"],
    [/\b(wine|champagne|prosecco|beer|whiske?y|bourbon|vodka|tequila|gin|rum|cocktails?|shaker|bottle of red|bottle of white|cider|seltzer)\b/i, "🍷"],
    [/\b(hot sauce|chili|chilli|chile|peppers?|salsa|sriracha|spicy)\b/i, "🌶️"],
    [/\b(chocolates?|cocoa|hot chocolate|candy|cookies?|snacks?|treats?|jerky|popcorn|fudge|truffles?|gummies|trader joe'?s)\b/i, "🍫"],
    [/\b(air ?fryer|waffle maker|toaster|blender|cooking|kitchen|spatula|pans?|knife|knives|baking|olive oil|cutting board|instant pot)\b/i, "🍳"],
    [/\b(plants?|succulents?|cactus|cacti|seeds?|flowers?|garden(ing)?|mushroom kit|terrarium|bonsai)\b/i, "🪴"],
    [/\b(string lights|lamp|lights?|lantern|led|night ?light)\b/i, "💡"],
    [/\b(phone|charger|power ?bank|cables?|smart plug|gadget|tripod|usb|tile|airtag|echo|alexa|ring light|portable charger)\b/i, "🔌"],
    [/\b(camera|instax|polaroid|photo|frame)\b/i, "📷"],
    [/\b(golf|pickleball|tennis|football|basketball|soccer|yoga|fitness|gym|weights|hiking|camping|bike|cycling|running|ski|snowboard|fishing)\b/i, "🏀"],
    [/\b(dogs?|cats?|pets?|puppy|kitten|leash|catnip|chew toy)\b/i, "🐾"],
    [/\b(paint(ing)?|sketch(book)?|crafts?|knitting|crochet|markers|colou?ring|art supplies|embroidery)\b/i, "🎨"],
    [/\b(ornaments?|christmas decor|holiday decor|wreath|stocking|nutcracker|tree topper|advent)\b/i, "🎄"],
    [/\b(gag|joke|prank|whoopee|ugly christmas|lol|funny)\b/i, "😂"],
    [/\b(pillows?|throw pillow|rug|mirror|decor|vase|clock|organizer|storage)\b/i, "🏠"],
];

export function guessGiftIcon(description: string): string {
    for (const [re, emoji] of RULES) if (re.test(description)) return emoji;
    return MYSTERY_ICON;
}
