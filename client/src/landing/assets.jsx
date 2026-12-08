// Artwork from the Quivom asset pack (design/quivom-assets). Vite fingerprints these,
// so only the images imported here end up in the build.
// Each entry: { src, srcSet, w, h, alt }. `srcSet` adds the @2x crop for sharp screens when the pack has one.
import heroComposite from '../assets/quivom/00-hero-composite.webp';
import laptop from '../assets/quivom/16-laptop-dashboard-preview.webp';
import laptop2x from '../assets/quivom/16-laptop-dashboard-preview@2x.png';
import phone from '../assets/quivom/15-phone-dashboard-preview.webp';
import phone2x from '../assets/quivom/15-phone-dashboard-preview@2x.png';
import posKit from '../assets/quivom/03-pos-counter-kit.webp';
import posKit2x from '../assets/quivom/03-pos-counter-kit@2x.png';
import retail from '../assets/quivom/06-retail-shop-photo.webp';
import retail2x from '../assets/quivom/06-retail-shop-photo@2x.png';
import gym from '../assets/quivom/07-gym-fitness-photo.webp';
import gym2x from '../assets/quivom/07-gym-fitness-photo@2x.png';
import tuition from '../assets/quivom/08-tuition-centre-photo.webp';
import tuition2x from '../assets/quivom/08-tuition-centre-photo@2x.png';
import hostel from '../assets/quivom/09-hostel-pg-photo.webp';
import hostel2x from '../assets/quivom/09-hostel-pg-photo@2x.png';
import mess from '../assets/quivom/10-mess-canteen-photo.webp';
import mess2x from '../assets/quivom/10-mess-canteen-photo@2x.png';

const img = (src, w, h, alt, src2x) => ({ src, srcSet: src2x ? `${src} 1x, ${src2x} 2x` : undefined, w, h, alt });

export const ART = {
  // 00-hero-composite: the owner at his counter with the app on a phone (the hero reference's centre)
  hero: img(heroComposite, 945, 822, "A smiling shop owner with arms crossed at his billing counter, with a receipt printer, a UPI scan-and-pay stand and the Quivom app open on a phone"),
  laptop: img(laptop, 360, 255, 'The Quivom dashboard on a laptop, showing sales, bills, fees collected and a sales chart', laptop2x),
  phone: img(phone, 350, 575, "The Quivom app on a phone, showing today's collection, bills, low stock and a button to send a bill on WhatsApp", phone2x),
  posKit: img(posKit, 530, 260, 'A billing counter with a receipt printer, a UPI scan-and-pay stand and a card machine', posKit2x),
};

// Photos for each business type, keyed like CATEGORIES in content.js
export const CATEGORY_PHOTOS = {
  shop: img(retail, 378, 157, 'Shelves stocked with groceries in a retail shop', retail2x),
  gym: img(gym, 370, 121, 'A rack of dumbbells in a gym', gym2x),
  tuition: img(tuition, 375, 119, 'A tuition classroom with desks and a blackboard', tuition2x),
  hostel: img(hostel, 378, 128, 'A furnished hostel room with a bed and a window', hostel2x),
  mess: img(mess, 378, 133, 'Trays of freshly cooked food at a mess counter', mess2x),
};

/** <img> with size hints (no layout shift), lazy loading below the fold and async decoding. */
export function Art({ art, className, eager, alt, sizes, ...rest }) {
  return (
    <img
      className={className}
      src={art.src}
      srcSet={art.srcSet}
      sizes={sizes}
      width={art.w}
      height={art.h}
      alt={alt ?? art.alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      {...(eager ? { fetchPriority: 'high' } : {})}
      {...rest}
    />
  );
}
