import type { StarterPreset } from '../types';

export const TLD_OPTIONS = [
  '.com',
  '.org',
  '.ai',
  '.io',
  '.dev',
  '.co',
  '.app',
  '.net',
  '.studio',
  '.xyz',
] as const;

export const STARTER_PRESETS: StarterPreset[] = [
  {
    id: 'nordic-studio',
    domainName: 'nordicform',
    tld: '.studio',
    title: 'NordicForm Architectural Studio',
    category: 'Architecture',
    description: 'Editorial portfolio with daylight gallery, project index, and client inquiry form.',
    imageUrl: './src/assets/images/starter_architecture_studio_1795608842637.jpg',
    prompt:
      'Design a refined Scandinavian architectural practice website for NordicForm Studio. Include an editorial hero statement, 3 featured residential and cultural projects with location and year metadata, a studio philosophy section, and a minimal project inquiry form.',
  },
  {
    id: 'oak-roastery',
    domainName: 'oakandash',
    tld: '.com',
    title: 'Oak & Ash Coffee Roastery',
    category: 'Specialty Retail',
    description: 'Warm craft roastery storefront with single-origin catalog and tasting bar hours.',
    imageUrl: './src/assets/images/starter_coffee_roastery_1795608842655.jpg',
    prompt:
      'Create a warm, tactile specialty coffee roastery website for Oak & Ash. Feature current single-origin roasts with origin, tasting notes, and roast profile, an interactive brew guide tab switcher (Pour Over, Espresso, French Press), and cafe locations with opening hours.',
  },
  {
    id: 'kestrel-robotics',
    domainName: 'kestrel',
    tld: '.ai',
    title: 'Kestrel Autonomous Robotics',
    category: 'Research Lab',
    description: 'Technical showcase for manipulation hardware, SDK documentation, and lab updates.',
    imageUrl: './src/assets/images/starter_robotics_lab_1795608842017.jpg',
    prompt:
      'Build a sharp, high-contrast engineering website for Kestrel AI Robotics. Include a technical hero detailing 6-DOF precision assembly arms, an interactive hardware specification comparison table, research papers section, and a pilot program request form.',
  },
];
