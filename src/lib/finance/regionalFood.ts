/**
 * Curated, static dataset of signature regional dishes and food hubs.
 *
 * Powers the Offline-First Stop Guide: matched by reverse-geocoded
 * state/region or city aliases so the guide works even when GEMINI_API_KEY is
 * omitted. Each entry lists signature dishes plus a short note, and a direct
 * OpenStreetMap nearby-restaurants search link can be built from the city
 * name + coordinates.
 *
 * 100% pure TypeScript -- zero imports from React/Next/Supabase.
 */

export interface RegionalDish {
  name: string;
  description: string;
}

export interface RegionalFoodEntry {
  // Matched against reverse-geocoded state/UT name or city alias.
  region: string; // e.g. "Rajasthan", "Delhi", "Goa", "Maharashtra"
  cityAliases: string[]; // e.g. ["Jaipur", "Udaipur"]
  dishes: RegionalDish[];
  note?: string;
}

export const REGIONAL_FOOD: RegionalFoodEntry[] = [
  {
    region: 'Delhi',
    cityAliases: ['Delhi', 'New Delhi', 'NCR', 'Gurgaon', 'Gurugram'],
    dishes: [
      { name: 'Chole Bhature', description: 'Spicy chickpea curry with fried leavened bread.' },
      { name: 'Paratha', description: 'Stuffed flatbread from the lanes of Chandni Chowk.' },
      { name: 'Butter Chicken', description: 'Creamy tomato-based chicken curry.' },
      { name: 'Kebabs', description: "Old Delhi's charcoal-grilled seekh and boti kebabs." },
      { name: 'Chaat', description: 'Aloo tikki, golgappa and papri chaat from street stalls.' },
    ],
    note: 'Try Karim\'s near Jama Masjid and Paranthe Wali Gali in Chandni Chowk.',
  },
  {
    region: 'Rajasthan',
    cityAliases: ['Jaipur', 'Udaipur', 'Jodhpur', 'Pushkar', 'Ajmer', 'Jaisalmer'],
    dishes: [
      { name: 'Dal Baati Churma', description: 'Rajasthani classic: baked wheat balls with lentils and sweet crumble.' },
      { name: 'Gatte ki Sabzi', description: 'Gram-flour dumplings in a spiced yogurt curry.' },
      { name: 'Laal Maas', description: 'Fiery red mutton curry with Mathania chilies.' },
      { name: 'Ker Sangri', description: 'Desert beans and berries, a traditional Marwar dish.' },
      { name: 'Malpua', description: 'Sweet syrup-soaked pancakes, often served with rabri.' },
    ],
    note: 'In Jaipur, try LMB (Laxmi Mishthan Bhandar) for dal baati and ghewar.',
  },
  {
    region: 'Uttar Pradesh',
    cityAliases: ['Agra', 'Varanasi', 'Lucknow', 'Ayodhya', 'Mathura', 'Allahabad', 'Prayagraj'],
    dishes: [
      { name: 'Petha', description: 'Agra\'s translucent ash-gourd candy.' },
      { name: 'Tunday Kebab', description: 'Lucknow\'s iconic melt-in-the-mouth galouti kebab.' },
      { name: 'Aloo Tikki', description: 'Spiced potato patties served with tamarind chutney.' },
      { name: 'Malaiyo', description: 'Winter-only frosted milk delicacy of Varanasi.' },
    ],
    note: 'Paratha wali gali and Chowk are the street-food hubs in Lucknow.',
  },
  {
    region: 'Maharashtra',
    cityAliases: ['Mumbai', 'Pune', 'Nashik'],
    dishes: [
      { name: 'Vada Pav', description: "Mumbai's spiced potato fritter in a bun." },
      { name: 'Pav Bhaji', description: 'Buttery mashed vegetable curry with soft bread rolls.' },
      { name: 'Misal Pav', description: 'Spicy curried sprouts with pav, a Pune breakfast staple.' },
      { name: 'Puran Poli', description: 'Sweet lentil-stuffed flatbread.' },
    ],
    note: 'Mumbai\'s Chowpatty and street stalls serve the best vada pav.',
  },
  {
    region: 'Goa',
    cityAliases: ['Goa', 'Panaji', 'Margao', 'Calangute', 'Baga'],
    dishes: [
      { name: 'Vindaloo', description: 'Tangy, spicy pork (or chicken) curry with vinegar and garlic.' },
      { name: 'Xacuti', description: 'Rich coconut-and-spice curry, traditionally chicken or lamb.' },
      { name: 'Bebinca', description: 'Layered Goan coconut cake.' },
      { name: 'Fish Curry Rice', description: 'Coconut curry with local fish and steamed rice.' },
    ],
    note: 'Beach shacks in Calangute and Baga serve fresh seafood curry rice.',
  },
  {
    region: 'Kerala',
    cityAliases: ['Kochi', 'Cochin', 'Thiruvananthapuram', 'Trivandrum', 'Munnar', 'Alleppey'],
    dishes: [
      { name: 'Sadya', description: 'Traditional vegetarian feast served on a banana leaf.' },
      { name: 'Appam with Stew', description: 'Lacy rice pancakes with coconut-milk stew.' },
      { name: 'Prawn Curry', description: 'Coconut-based Kerala-style prawn curry.' },
      { name: 'Banana Chips', description: 'Crispy fried plantain chips.' },
    ],
    note: 'Alleppey houseboat meals feature fresh karimeen (pearl spot) fish.',
  },
  {
    region: 'Tamil Nadu',
    cityAliases: ['Chennai', 'Madurai', 'Coimbatore', 'Ooty', 'Kodaikanal', 'Pondicherry', 'Puducherry'],
    dishes: [
      { name: 'Dosa', description: 'Fermented rice-lentil crepe with sambar and chutney.' },
      { name: 'Idli', description: 'Steamed rice cakes served with sambar.' },
      { name: 'Chettinad Chicken', description: 'Spicy, peppery chicken curry from Chettinad.' },
      { name: 'Filter Coffee', description: 'Strong South Indian coffee with frothy milk.' },
    ],
    note: 'Chennai\'s Marina beach stalls serve classic sundal and bajji.',
  },
  {
    region: 'West Bengal',
    cityAliases: ['Kolkata', 'Calcutta', 'Darjeeling', 'Sundarbans'],
    dishes: [
      { name: 'Machher Jhol', description: 'Light, spicy Bengali fish curry with rice.' },
      { name: 'Rosogolla', description: 'Spongy cottage-cheese balls in syrup.' },
      { name: 'Kathi Roll', description: 'Kolkata\'s iconic skewered kebab wrapped in paratha.' },
      { name: 'Phuchka', description: 'Bengali-style crispy hollow puris with tamarind water.' },
    ],
    note: 'College Street and Park Street are legendary for Kolkata food.',
  },
  {
    region: 'Punjab',
    cityAliases: ['Amritsar', 'Ludhiana', 'Chandigarh', 'Jalandhar'],
    dishes: [
      { name: 'Butter Chicken', description: 'Punjabi-origin creamy tomato chicken curry.' },
      { name: 'Sarson da Saag with Makki di Roti', description: 'Mustard greens with corn flatbread.' },
      { name: 'Amritsari Kulcha', description: 'Stuffed flatbread from Amritsar\'s golden temple area.' },
      { name: 'Lassi', description: 'Thick, sweetened yogurt drink served in tall glasses.' },
    ],
    note: "Amritsar's dhabas serve authentic butter chicken and kulchas.",
  },
  {
    region: 'Gujarat',
    cityAliases: ['Ahmedabad', 'Surat', 'Vadodara', 'Rajkot', 'Gandhinagar'],
    dishes: [
      { name: 'Dhokla', description: 'Steamed fermented rice-and-chickpea snack.' },
      { name: 'Thepla', description: 'Spiced fenugreek flatbread, a travel staple.' },
      { name: 'Undhiyu', description: 'Mixed winter vegetable casserole from Surat.' },
      { name: 'Fafda Jalebi', description: 'Crispy gram-flour sticks with sweet jalebi.' },
    ],
    note: 'Manek Chowk in Ahmedabad transforms into a street-food market at night.',
  },
  {
    region: 'Karnataka',
    cityAliases: ['Bangalore', 'Bengaluru', 'Mysore', 'Mysuru', 'Hampi', 'Coorg'],
    dishes: [
      { name: 'Masala Dosa', description: 'Crispy rice crepe with potato filling.' },
      { name: 'Bisi Bele Bath', description: 'Hot lentil-rice dish with vegetables and tamarind.' },
      { name: 'Mysore Pak', description: 'Rich gram-flour and ghee sweet from Mysore.' },
      { name: 'Filter Coffee', description: 'South Indian decoction coffee.' },
    ],
    note: 'Bengaluru\'s VV Puram food street is famous for evening snacks.',
  },
  {
    region: 'Telangana',
    cityAliases: ['Hyderabad', 'Secunderabad', 'Warangal'],
    dishes: [
      { name: 'Hyderabadi Biryani', description: 'Fragrant dum-cooked basmati rice with meat.' },
      { name: 'Haleem', description: 'Slow-cooked wheat, lentil and meat stew (Ramadan special).' },
      { name: 'Qubani ka Meetha', description: 'Dried apricot dessert topped with cream.' },
      { name: 'Irani Chai', description: 'Strong milky tea from Hyderabad\'s Irani cafes.' },
    ],
    note: 'Charminar and the Old City are the biryani and haleem heartland.',
  },
  {
    region: 'Madhya Pradesh',
    cityAliases: ['Indore', 'Bhopal', 'Ujjain', 'Gwalior', 'Khajuraho'],
    dishes: [
      { name: 'Poha', description: 'Flattened rice with onions, peanuts and sev.' },
      { name: 'Bhutte ka Kees', description: 'Grated corn cooked with milk and spices.' },
      { name: 'Dal Bafla', description: 'Wheat dough balls baked and served with dal.' },
      { name: 'Malpua', description: 'Sweet fried pancake served with rabri.' },
    ],
    note: 'Indore\'s Sarafa bazaar is a famous night street-food market.',
  },
  {
    region: 'Assam',
    cityAliases: ['Guwahati', 'Dibrugarh', 'Kaziranga', 'Tezpur'],
    dishes: [
      { name: 'Assamese Fish Curry', description: 'Light mustard-oil fish curry with tenga (sour).' },
      { name: 'Pitha', description: 'Rice cakes prepared during Bihu festivals.' },
      { name: 'Khar', description: 'Alkaline dish made from sun-dried banana-peel ash.' },
      { name: 'Duck Curry', description: 'Traditional duck with ash gourd and whole spices.' },
    ],
    note: 'Try a traditional Assamese thali in Guwahati.',
  },
  {
    region: 'Jammu & Kashmir',
    cityAliases: ['Srinagar', 'Gulmarg', 'Pahalgam', 'Jammu', 'Leh', 'Ladakh'],
    dishes: [
      { name: 'Rogan Josh', description: 'Aromatic Kashmiri lamb curry.' },
      { name: 'Dum Aloo', description: 'Baby potatoes in a rich yogurt gravy.' },
      { name: 'Kahwa', description: 'Saffron-infused green tea with almonds.' },
      { name: 'Gustaba', description: 'Minced mutton meatballs in gravy (Wazwan).' },
    ],
    note: 'A Wazwan feast is the pinnacle of Kashmiri cuisine.',
  },
  {
    region: 'International',
    cityAliases: ['Bangkok', 'Phuket', 'Chiang Mai', 'Bali', 'Ubud', 'Dubai', 'Abu Dhabi', 'Singapore', 'Kuala Lumpur', 'London', 'Paris', 'New York', 'Tokyo'],
    dishes: [
      { name: 'Pad Thai', description: 'Stir-fried rice noodles with tamarind and peanuts.' },
      { name: 'Nasi Goreng', description: 'Indonesian fried rice with egg and prawn crackers.' },
      { name: 'Shawarma', description: 'Middle Eastern spit-roasted meat in flatbread.' },
      { name: 'Croissant', description: 'Buttery French laminated pastry.' },
    ],
    note: 'Use OpenStreetMap to find highly rated restaurants near your stop.',
  },
];

/**
 * Looks up food entries for a region or any of its city aliases (case-insensitive).
 */
export function findRegionalFood(regionOrCity: string): RegionalFoodEntry[] {
  const key = regionOrCity.trim().toLowerCase();
  if (!key) return [];
  return REGIONAL_FOOD.filter(
    (e) =>
      e.region.toLowerCase() === key ||
      e.cityAliases.some((a) => a.toLowerCase() === key)
  );
}

/**
 * Builds an OpenStreetMap nearby-restaurants search URL for a stop.
 */
export function osmRestaurantsUrl(lat: number, lng: number, query = 'restaurant'): string {
  return `https://www.openstreetmap.org/search?query=${encodeURIComponent(query)}#map=auto/${lat.toFixed(6)}/${lng.toFixed(6)}`;
}
