import { Bug, Cpu, Droplets, Hammer, Paintbrush, Sparkles, Wind, Zap } from 'lucide-react';

const categoryInfo = {
  electrician: {
    label: 'Electrician',
    description: 'Wiring, switches and electrical repairs',
    icon: Zap,
    synonyms: ['electrician', 'electricians', 'electrical', 'electric', 'bijli wala', 'bijli', 'bijli ka kaam', 'बिजली वाला', 'बिजली', 'light repair', 'light kharab', 'fan repair', 'fan kharab', 'pankha kharab', 'पंखा खराब', 'switch repair', 'wiring', 'wire repair', 'electrcian', 'eletrician']
  },
  plumber: {
    label: 'Plumbing',
    description: 'Leaks, taps, fittings and water lines',
    icon: Droplets,
    synonyms: ['plumber', 'plumbing', 'plumbers', 'pla', 'nal wala', 'nal', 'nal repair', 'nal thik karna', 'nal leak', 'नल', 'नल ठीक करना', 'tap repair', 'pipe leakage', 'pipe leak', 'nal leak', 'pipe repair', 'pani leak', 'paani leak', 'पानी लीक', 'water leakage', 'water leak', 'leaking tap', 'plumming']
  },
  ac_repair: {
    label: 'AC Repair',
    description: 'Air-conditioner service and repair',
    icon: Wind,
    synonyms: ['ac repair', 'ac service', 'ac servicing', 'ac mechanic', 'ac thik karna', 'ac thik karwana', 'एसी ठीक करना', 'air conditioner', 'air conditioning', 'ac gas', 'ac cooling']
  },
  cleaning: {
    label: 'Cleaning',
    description: 'Home cleaning and housekeeping',
    icon: Sparkles,
    synonyms: ['cleaning', 'cleaner', 'safai', 'safai karwani', 'safai karwani hai', 'घर की सफाई', 'सफाई', 'ghar ki safai', 'home cleaning', 'bathroom cleaning', 'deep cleaning', 'house cleaning']
  },
  carpenter: {
    label: 'Carpentry',
    description: 'Furniture, doors and wood repairs',
    icon: Hammer,
    synonyms: ['carpenter', 'carpentry', 'badhai', 'बढ़ई', 'furniture repair', 'bed repair', 'door repair', 'cabinet repair', 'wood repair', 'furniture fixing']
  },
  painter: {
    label: 'Painting',
    description: 'Home and wall painting services',
    icon: Paintbrush,
    synonyms: ['painting', 'painter', 'rangai', 'रंगाई', 'paint karwana', 'paint karana', 'wall painting', 'ghar paint', 'house painting', 'paint job']
  },
  pest_control: {
    label: 'Pest Control',
    description: 'Pest prevention and treatment',
    icon: Bug,
    synonyms: ['pest control', 'pests', 'keede', 'कीड़े', 'keede maarna', 'cockroach', 'cockroaches', 'termite', 'termites', 'chuhe', 'चूहे', 'rat control', 'insect control']
  },
  appliance_repair: {
    label: 'Appliance Repair',
    description: 'Repair for listed home appliances',
    icon: Cpu,
    synonyms: ['appliance repair', 'washing machine repair', 'washing machine kharab', 'fridge repair', 'fridge kharab', 'refrigerator repair', 'refrigerator kharab', 'microwave repair', 'ro repair', 'appliance mechanic', 'machine repair']
  }
};

export const SERVICE_SEARCH_SYNONYMS = Object.freeze(Object.fromEntries(
  Object.entries(categoryInfo).map(([category, info]) => [category, Object.freeze([...info.synonyms])])
));

const normalize = (value) => String(value || '')
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('en-IN')
  .replace(/[^\p{L}\p{N}\s]/gu, ' ')
  .trim()
  .replace(/\s+/g, ' ');

export const normalizeServiceSearchText = normalize;

const scoreAlias = (query, alias) => {
  if (query === alias) return 120;
  if (alias.startsWith(query)) return 100 + Math.min(query.length, 12);
  if (query.startsWith(alias) && alias.length >= 3) return 90 + Math.min(alias.length, 12);
  if (alias.includes(query) && query.length >= 3) return 75 + Math.min(query.length, 12);
  if (query.includes(alias) && alias.length >= 4) return 70 + Math.min(alias.length, 12);
  return 0;
};

export const getServiceSuggestions = (input, { minimumCharacters = 2, limit = 8 } = {}) => {
  const query = normalize(input);
  if (query.length < minimumCharacters) return [];

  const matches = Object.entries(categoryInfo).flatMap(([categoryId, info]) => {
    const synonymList = [...new Set([info.label, ...(SERVICE_SEARCH_SYNONYMS[categoryId] || [])].map(normalize).filter(Boolean))];
    const rankedAliases = synonymList.map((synonym) => ({ synonym, score: scoreAlias(query, synonym) })).sort((a, b) => b.score - a.score || a.synonym.localeCompare(b.synonym));
    const bestScore = rankedAliases[0]?.score || 0;
    if (!bestScore) return [];
    return [{
      categoryId,
      label: info.label,
      description: info.description,
      matchedPhrase: rankedAliases[0]?.synonym || info.label,
      icon: info.icon,
      score: bestScore
    }];
  });

  return matches.sort((a, b) => b.score - a.score || a.label.localeCompare(b.label)).slice(0, limit);
};
