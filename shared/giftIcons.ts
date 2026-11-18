/**
 * Gift icons. The giver picks one when adding their gift (our guess is pre-selected); it stays hidden
 * until the gift is opened, like the description. Shared so the Worker can validate picks.
 */
export const MYSTERY_ICON = "🎁";

/** [icon, label, extra words people might search for]. */
export const GIFT_ICONS: ReadonlyArray<readonly [emoji: string, label: string, keywords: string]> = [
    [MYSTERY_ICON, "Keep it a mystery", "mystery surprise secret unknown"],
    ["💳", "Gift card or cash", "gift card cash money voucher amazon target starbucks visa"],
    ["🎟️", "Tickets or scratch-offs", "tickets lottery scratch off concert movie event"],
    ["🎲", "Board or card game", "board game card game dice catan uno jenga cards"],
    ["🧩", "Puzzle", "puzzle jigsaw brain teaser"],
    ["🎮", "Video game", "video game nintendo switch xbox playstation gaming controller"],
    ["🧱", "Building set", "lego building blocks set model kit"],
    ["🧸", "Toy or plush", "toy plush stuffed squishmallow funko nerf kids"],
    ["📚", "Book", "book novel kindle reading journal notebook comic"],
    ["🎧", "Headphones or speaker", "headphones airpods earbuds speaker music audio karaoke vinyl"],
    ["🔌", "Gadget", "gadget tech charger phone cable smart device electronics"],
    ["📷", "Camera or photo", "camera photo instax polaroid frame picture"],
    ["🕯️", "Candle", "candle scent wax diffuser"],
    ["🧴", "Bath and self-care", "bath body lotion soap spa self care skincare perfume cologne"],
    ["💅", "Beauty", "beauty makeup nail polish hair cosmetics"],
    ["💎", "Jewelry", "jewelry necklace earrings ring bracelet watch"],
    ["🧦", "Socks", "socks"],
    ["🧣", "Cozy wear", "cozy clothes blanket scarf hat hoodie sweater slippers pajamas wear"],
    ["🏠", "Home", "home decor pillow rug house"],
    ["💡", "Lights", "lights lamp string lights led"],
    ["🪴", "Plant", "plant succulent garden flowers seeds"],
    ["☕", "Coffee or tea", "coffee tea mug cup espresso"],
    ["🥤", "Tumbler or bottle", "tumbler bottle stanley yeti drinkware cup"],
    ["🍷", "Drinks", "drinks wine beer alcohol liquor cocktail spirits"],
    ["🍫", "Sweets and snacks", "sweets snacks candy chocolate treats cookies food"],
    ["🌶️", "Spicy", "spicy hot sauce chili pepper"],
    ["🍳", "Kitchen", "kitchen cooking baking gadget utensil"],
    ["🏀", "Sports and outdoors", "sports outdoors fitness golf ball gym hiking"],
    ["🐾", "Pets", "pets dog cat"],
    ["🎨", "Arts and crafts", "arts crafts painting drawing knitting"],
    ["🎄", "Holiday decor", "holiday decor christmas ornament festive"],
    ["😂", "Gag gift", "gag gift joke funny prank silly"],
];

/**
 * A valid icon, or "" (meaning: show our guess). Any single emoji is allowed (the picker searches
 * every emoji), but nothing else: no text, no several emoji, nothing long.
 */
export function sanitizeGiftIcon(raw: unknown): string {
    if (typeof raw !== "string") return "";
    const t = raw.trim();
    if (!t || t.length > 16) return "";
    if (!/^(?:\p{Regional_Indicator}{2}|\p{Extended_Pictographic}[\p{Emoji_Modifier}\u{FE0F}\u{20E3}]*(?:\u{200D}\p{Extended_Pictographic}[\p{Emoji_Modifier}\u{FE0F}]*)*)$/u.test(t)) return "";
    return t;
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

/** Every icon the description matches, best first (for the picker's suggestions). */
export function suggestGiftIcons(description: string, max = 4): string[] {
    const out: string[] = [];
    for (const [re, emoji] of RULES) if (re.test(description) && !out.includes(emoji)) out.push(emoji);
    return out.slice(0, max);
}

/** Icons whose label or keywords match what someone typed into the picker's search box. */
export function searchGiftIcons(query: string): string[] {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return GIFT_ICONS.map(([emoji]) => emoji);
    return GIFT_ICONS
        .filter(([, label, keywords]) => {
            const hay = `${label} ${keywords}`.toLowerCase();
            return words.every(w => hay.includes(w));
        })
        .map(([emoji]) => emoji);
}
