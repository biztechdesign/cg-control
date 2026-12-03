// One icon per service card value and per industry, shared by the home page
// and the listing pages (Google Material Symbols, outlined, weight 400).
import IconAutomation from '@material-symbols/svg-400/outlined/precision_manufacturing.svg';
import IconScada from '@material-symbols/svg-400/outlined/dashboard.svg';
import IconSecurity from '@material-symbols/svg-400/outlined/shield_lock.svg';
import IconInfrastructure from '@material-symbols/svg-400/outlined/dns.svg';
import IconVision from '@material-symbols/svg-400/outlined/frame_inspect.svg';
import IconSupport from '@material-symbols/svg-400/outlined/build.svg';
import IconPharma from '@material-symbols/svg-400/outlined/pill.svg';
import IconMedical from '@material-symbols/svg-400/outlined/syringe.svg';
import IconFood from '@material-symbols/svg-400/outlined/local_drink.svg';
import IconIndustrial from '@material-symbols/svg-400/outlined/factory.svg';

export const serviceIcons = {
  gear: IconAutomation,
  monitor: IconScada,
  shield: IconSecurity,
  stack: IconInfrastructure,
  eye: IconVision,
  wrench: IconSupport,
};

const industryIcons: Record<string, typeof IconIndustrial> = {
  'pharma-life-sciences': IconPharma,
  'medical-devices': IconMedical,
  'food-beverage-dairy': IconFood,
  'industrial-manufacturing': IconIndustrial,
};

/** An industry added later without an icon falls back to the factory. */
export const industryIcon = (slug: string) => industryIcons[slug] ?? IconIndustrial;
