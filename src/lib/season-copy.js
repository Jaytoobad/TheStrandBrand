/* ============================================================================
   Seasonal copy — customer-facing text for the banner and greeting pop-up.
   All copy lives here so it can be edited in one place.
   ============================================================================ */

export function getSeasonCopy({ season, phase, daysUntilChristmas, newYear }) {
  if (season === 'christmas') {
    return getChristmasCopy(phase, daysUntilChristmas);
  }
  if (season === 'newyear') {
    return getNewYearCopy(newYear);
  }
  return null;
}

function getChristmasCopy(phase, daysUntilChristmas) {
  const base = {
    eyebrow: '✦ Season’s Greetings ✦',
    pill: 'Book early — December slots fill fast',
  };

  let bannerText, bannerCta, title, subtitle, body, primaryCta, secondaryCta;

  if (phase === 'early') {
    bannerText = '✦ Merry Christmas from TheStrandBrand — book your December brow appointment early while slots last ✦';
    bannerCta = 'Book Your December Slot';
    title = 'Merry Christmas from TheStrandBrand';
    subtitle = 'Wishing you a Merry Christmas and a radiant festive season.';
    body = 'Thank you for trusting us with your brows all year. December appointments are filling quickly — secure your holiday session early so you look and feel your best for the celebrations.';
    primaryCta = 'Book Your December Slot';
    secondaryCta = 'Continue to Site';
  } else if (phase === 'mid') {
    bannerText = `✦ Only ${daysUntilChristmas} days until Christmas — book your festive brow appointment now ✦`;
    bannerCta = 'Book Before Christmas';
    title = 'Merry Christmas from TheStrandBrand';
    subtitle = 'Christmas is almost here — have your brows ready for the celebrations.';
    body = `With just ${daysUntilChristmas} days until Christmas, now is the perfect time for a festive brow touch-up. Our December schedule is filling fast — book your appointment today.`;
    primaryCta = 'Book Before Christmas';
    secondaryCta = 'Explore Site';
  } else if (phase === 'late') {
    bannerText = '✦ Last-chance Christmas brow appointments — book now ✦';
    bannerCta = 'Last-chance Booking';
    title = 'Last-chance Christmas Booking';
    subtitle = 'Final festive appointments available — book before they’re gone.';
    body = "Christmas is just around the corner and our December diary is nearly full. If you still need a festive brow appointment, book now before all slots are gone.";
    primaryCta = 'Book Last-chance Slot';
    secondaryCta = 'Explore Site';
  } else {
    // eve
    bannerText = '✦ Christmas Eve — last chance to book your festive brow appointment ✦';
    bannerCta = 'Book Christmas Eve Slot';
    title = 'Christmas Eve — Last Chance';
    subtitle = "It's Christmas Eve — book your final festive appointment.";
    body = "It's Christmas Eve! We have a few last-minute festive brow appointments left. Book now to look your best for tomorrow's celebrations.";
    primaryCta = 'Book Christmas Eve Slot';
    secondaryCta = 'Explore Site';
  }

  return { eyebrow: base.eyebrow, bannerText, bannerCta, title, subtitle, body, primaryCta, secondaryCta, pill: base.pill };
}

function getNewYearCopy(newYear) {
  return {
    eyebrow: '✦ Happy New Year ✦',
    bannerText: `✦ Happy New Year from TheStrandBrand — start ${newYear} with effortless, sculpted brows ✦`,
    bannerCta: 'Book Your January Slot',
    title: 'Happy New Year',
    subtitle: 'Start the year with effortless, sculpted brows.',
    body: `Happy New Year from TheStrandBrand Brow Atelier! Start ${newYear} with effortless, sculpted brows. Reserve your January appointment now to lock in your preferred date and time.`,
    primaryCta: 'Book Your January Slot',
    secondaryCta: 'Explore Site',
    pill: 'New year, fresh brows',
  };
}
