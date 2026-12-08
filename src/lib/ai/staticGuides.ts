export interface StopGuideData {
  city: string;
  placesToVisit: { name: string; highlight: string }[];
  localFood: { dish: string; whereToTry: string }[];
  travelTip: string;
  source: 'ai' | 'cache' | 'fallback';
}

const CURATED_INDIAN_GUIDES: Record<string, Omit<StopGuideData, 'source'>> = {
  delhi: {
    city: 'Delhi',
    placesToVisit: [
      { name: 'Humayun’s Tomb', highlight: 'Mughal garden architecture; best visited before 9 AM' },
      { name: 'Red Fort & Chandni Chowk', highlight: 'Heritage walk and rickshaw ride through Old Delhi' },
      { name: 'India Gate & Kartavya Path', highlight: 'Evening group stroll and illuminated monuments' },
    ],
    localFood: [
      { dish: 'Paranthe & Jalebi', whereToTry: 'Paranthe Wali Gali, Chandni Chowk' },
      { dish: 'Chole Bhature', whereToTry: 'Sitaram Diwan Chand, Paharganj' },
      { dish: 'Butter Chicken & Kebabs', whereToTry: 'Jama Masjid / Connaught Place' },
    ],
    travelTip: 'Use Delhi Metro Yellow/Violet lines to skip Old Delhi traffic before boarding trains.',
  },
  jaipur: {
    city: 'Jaipur',
    placesToVisit: [
      { name: 'Amber Fort', highlight: 'Hilltop palace with Sheesh Mahal; reach by 8:30 AM' },
      { name: 'Hawa Mahal & City Palace', highlight: 'Iconic Pink City facades and courtyard museums' },
      { name: 'Nahargarh Fort', highlight: 'Panoramic sunset over the Jaipur skyline' },
    ],
    localFood: [
      { dish: 'Dal Baati Churma', whereToTry: 'Chokhi Dhani or Spice Court' },
      { dish: 'Pyaaz Kachori', whereToTry: 'Rawat Mishtan Bhandar, Sindhi Camp' },
      { dish: 'Kulhad Lassi', whereToTry: 'Lassiwala on MI Road' },
    ],
    travelTip: 'Buy the composite monument ticket if your group plans to visit Amber, Nahargarh, and Jantar Mantar.',
  },
  ajmer: {
    city: 'Ajmer',
    placesToVisit: [
      { name: 'Ajmer Sharif Dargah', highlight: 'Historic Sufi shrine; keep shoes at official stands' },
      { name: 'Ana Sagar Lake', highlight: 'Breezy marble baradari promenade for a quick stopover' },
      { name: 'Adhai Din Ka Jhonpra', highlight: '12th-century Indo-Islamic sandstone arches' },
    ],
    localFood: [
      { dish: 'Kadhi Kachori', whereToTry: 'Station Road breakfast stalls' },
      { dish: 'Sohan Halwa', whereToTry: 'Naya Bazaar sweet shops' },
    ],
    travelTip: 'Ajmer to Pushkar is only ~30 mins via the Nag Pahar ghat road—scooters or cabs work great.',
  },
  pushkar: {
    city: 'Pushkar',
    placesToVisit: [
      { name: 'Pushkar Lake & 52 Ghats', highlight: 'Peaceful evening aarti and sunset views' },
      { name: 'Brahma Temple', highlight: 'One of the very few Brahma temples in the world' },
      { name: 'Savitri Mata Ropeway', highlight: 'Hilltop view of Pushkar valley and desert dunes' },
    ],
    localFood: [
      { dish: 'Malpua & Rabri', whereToTry: 'Sarweshwar Temple road sweet stalls' },
      { dish: 'Rooftop Falafel & Chai', whereToTry: 'Main Bazaar lake-view cafes' },
    ],
    travelTip: 'Most of Pushkar market is pedestrian-friendly; park rented scooters near Varah Ghat.',
  },
  udaipur: {
    city: 'Udaipur',
    placesToVisit: [
      { name: 'City Palace & Lake Pichola', highlight: 'Sunset boat ride past Jag Mandir' },
      { name: 'Ambrai Ghat', highlight: 'Best nighttime photo spot facing the illuminated palace' },
      { name: 'Monsoon Palace (Sajjangarh)', highlight: '360-degree view of Aravalli hills and lakes' },
    ],
    localFood: [
      { dish: 'Dal Baati & Gatte ki Sabzi', whereToTry: 'Natraj Dining Hall' },
      { dish: 'Lakeside Rajasthani Thali', whereToTry: 'Ambrai Restaurant or Upre' },
    ],
    travelTip: 'Old City lanes around Gangaur Ghat are very narrow—walk or take autos instead of a large cab.',
  },
  goa: {
    city: 'Goa',
    placesToVisit: [
      { name: 'Chapora Fort & Vagator', highlight: 'Sunset cliffs overlooking the Arabian Sea' },
      { name: 'Fontainhas, Panaji', highlight: 'Colorful Portuguese heritage quarter walk' },
      { name: 'Palolem Beach', highlight: 'Calm crescent bay ideal for kayaking' },
    ],
    localFood: [
      { dish: 'Goan Fish Curry & Rice', whereToTry: 'Ritz Classic or Vinayak Family Restaurant' },
      { dish: 'Bebinca & Poi', whereToTry: 'Local Panaji bakeries' },
    ],
    travelTip: 'Renting scooters per day is the easiest way to hop between North Goa beaches.',
  },
  manali: {
    city: 'Manali',
    placesToVisit: [
      { name: 'Solang Valley & Atal Tunnel', highlight: 'Alpine views and adventure activities' },
      { name: 'Hadimba Devi Temple', highlight: 'Cedar forest pagoda in Old Manali' },
      { name: 'Jogini Waterfall', highlight: 'Scenic 1-hour group hike from Vashisht' },
    ],
    localFood: [
      { dish: 'Siddu & River Trout', whereToTry: 'Johnson’s Cafe or Old Manali cafes' },
      { dish: 'Momos & Thukpa', whereToTry: 'Mall Road Tibetan stalls' },
    ],
    travelTip: 'Check Rohtang/Atal Tunnel weather early morning before booking a shared cab.',
  },
};

export function normalizeCityKey(cityName: string): string {
  return cityName
    .toLowerCase()
    .split(',')[0]
    .trim()
    .replace(/[^a-z0-9]+/g, '_');
}

export function getStaticStopGuide(cityName: string): StopGuideData {
  const key = normalizeCityKey(cityName);
  const match = Object.entries(CURATED_INDIAN_GUIDES).find(([k]) => key.includes(k));
  if (match) {
    return { ...match[1], source: 'fallback' };
  }

  const cleanCity = cityName.split(',')[0].trim() || cityName;
  return {
    city: cleanCity,
    placesToVisit: [
      { name: `${cleanCity} Historic Center`, highlight: 'Start with a walking tour of the main heritage landmarks' },
      { name: `${cleanCity} Sunset Viewpoint`, highlight: 'Great spot for group photos at golden hour' },
      { name: 'Local Bazaar & Craft Market', highlight: 'Explore regional handicrafts and street culture' },
    ],
    localFood: [
      { dish: 'Regional Special Thali', whereToTry: `Top-rated family dining halls near ${cleanCity} center` },
      { dish: 'Evening Street Chai & Snacks', whereToTry: 'Main market square' },
    ],
    travelTip: `Confirm arrival buffers with your group before locking inter-stop transport out of ${cleanCity}.`,
    source: 'fallback',
  };
}
