import React from 'react';
import {
  Wind,
  Zap,
  Droplets,
  Sparkles,
  Hammer,
  Paintbrush,
  Cpu,
  Bug,
  ChevronRight,
  Check
} from 'lucide-react';

export const SERVICE_CATEGORIES = [
  {
    id: 'ac_repair',
    label: 'AC & Cooling',
    subtitle: 'Servicing, gas refill & install',
    icon: Wind,
    image:
      'https://images.unsplash.com/photo-1621905251189-08b45d6a269e?auto=format&fit=crop&w=600&q=80'
  },
  {
    id: 'electrician',
    label: 'Electrician',
    subtitle: 'Wiring, switches & inverters',
    icon: Zap,
    image:
      'https://images.unsplash.com/photo-1621905252507-b35492cc74b4?auto=format&fit=crop&w=600&q=80'
  },
  {
    id: 'plumber',
    label: 'Plumber',
    subtitle: 'Leaks, fittings & water tanks',
    icon: Droplets,
    image:
      'https://images.unsplash.com/photo-1585704032915-c3400ca199e7?auto=format&fit=crop&w=600&q=80'
  },
  {
    id: 'cleaning',
    label: 'Home Cleaning',
    subtitle: 'Deep home, sofa & kitchen',
    icon: Sparkles,
    image:
      'https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=600&q=80'
  },
  {
    id: 'carpenter',
    label: 'Carpenter',
    subtitle: 'Furniture repair, locks & doors',
    icon: Hammer,
    image:
      'https://images.unsplash.com/photo-1504148455328-c376907d081c?auto=format&fit=crop&w=600&q=80'
  },
  {
    id: 'painter',
    label: 'Home Painting',
    subtitle: 'Interior, exterior & waterproofing',
    icon: Paintbrush,
    image:
      'https://images.unsplash.com/photo-1562259949-e8e7689d7828?auto=format&fit=crop&w=600&q=80'
  },
  {
    id: 'appliance_repair',
    label: 'Appliances',
    subtitle: 'Washing machine, fridge & RO',
    icon: Cpu,
    image:
      'https://images.unsplash.com/photo-1581092921461-eab62e97a780?auto=format&fit=crop&w=600&q=80'
  },
  { id: 'pest_control', label: 'Pest Control', subtitle: 'Termite, insects & prevention', icon: Bug, image: 'https://images.unsplash.com/photo-1584820927498-cfe5211fd8bf?auto=format&fit=crop&w=600&q=80' }
];

const CategoryGrid = ({
  categories = SERVICE_CATEGORIES,
  selectedCategory = 'All',
  onSelectCategory
}) => {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {categories.map((category) => {
        const Icon = category.icon;
        const isActive = selectedCategory === category.id;

        return (
          <button
            key={category.id}
            type="button"
            onClick={() => onSelectCategory && onSelectCategory(category.id)}
            aria-pressed={isActive}
            className={`group text-left rounded-2xl overflow-hidden border transition-all duration-200 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-brand-green ${
              isActive
                ? 'border-brand-green-dark ring-2 ring-brand-green/15 dark:border-green-500 shadow-sm'
                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:-translate-y-0.5 hover:shadow-md'
            }`}
          >
            <div className="relative h-36 overflow-hidden bg-slate-100 dark:bg-slate-800">
              <img
                src={category.image}
                alt={category.label}
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                loading="lazy"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/35 via-transparent to-transparent" />

              <div className="absolute top-3 left-3 w-9 h-9 rounded-xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm flex items-center justify-center shadow-sm border border-slate-200/60 dark:border-slate-700">
                <Icon className="w-4 h-4 text-slate-900 dark:text-slate-100" />
              </div>

              {isActive && (
                <span className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-brand-green-dark text-white text-[10px] font-semibold shadow-sm">
                  <Check className="w-3 h-3" />
                  Selected
                </span>
              )}
            </div>

            <div className="p-4 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="font-semibold text-slate-900 dark:text-white text-base truncate">
                  {category.label}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {category.subtitle}
                </p>
              </div>
              <ChevronRight
                className={`w-4 h-4 shrink-0 transition-all ${
                  isActive
                    ? 'text-green-600 dark:text-green-400 translate-x-0.5'
                    : 'text-slate-400 group-hover:text-slate-900 dark:group-hover:text-white group-hover:translate-x-0.5'
                }`}
              />
            </div>
          </button>
        );
      })}
    </div>
  );
};

export default CategoryGrid;
