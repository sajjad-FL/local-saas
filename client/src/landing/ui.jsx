import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import Icon from './icons.jsx';

export function useMediaQuery(query) {
  const get = () => (typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(query).matches : false);
  const [match, setMatch] = useState(get);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return match;
}

/** Fades content up the first time it scrolls into view (skipped when the user prefers reduced motion). */
export function Reveal({ as = 'div', delay = 0, className, children, ...rest }) {
  const reduce = useReducedMotion();
  const Tag = motion[as];
  if (reduce) {
    const Plain = as;
    return <Plain className={className} {...rest}>{children}</Plain>;
  }
  return (
    <Tag
      className={className}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '0px 0px -60px 0px' }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1], delay }}
      {...rest}
    >
      {children}
    </Tag>
  );
}

/** A button-styled link: internal routes use <Link>, in-page anchors and external URLs use <a>. */
export function Button({ to, variant = 'primary', size, block, icon, iconStart, children, className = '', ...rest }) {
  const cls = `qv-btn qv-btn-${variant}${size ? ` qv-btn-${size}` : ''}${block ? ' qv-btn-block' : ''} ${className}`.trim();
  const s = size === 'sm' ? 16 : 18;
  const body = <>{iconStart && <Icon name={iconStart} size={s} className="qv-btn-ic-start" />}{children}{icon && <Icon name={icon} size={s} />}</>;
  if (to && to.startsWith('/')) return <Link to={to} className={cls} {...rest}>{body}</Link>;
  return <a href={to} className={cls} {...rest}>{body}</a>;
}

export function SectionHeading({ eyebrow, title, text, id, align = 'center', invert }) {
  return (
    <Reveal className={`qv-sh qv-sh-${align}${invert ? ' qv-sh-invert' : ''}`}>
      {eyebrow && <span className="qv-eyebrow">{eyebrow}</span>}
      <h2 id={id}>{title}</h2>
      {text && <p>{text}</p>}
    </Reveal>
  );
}

export function BusinessCard({ icon, title, blurb, photo, to, delay }) {
  return (
    <Reveal delay={delay} className="qv-biz-wrap">
      <Link to={to} className="qv-biz">
        <span className="qv-biz-photo">
          <img src={photo.src} srcSet={photo.srcSet} width={photo.w} height={photo.h} alt="" loading="lazy" decoding="async" />
        </span>
        <span className="qv-biz-body">
          <Icon name={icon} size={26} strokeWidth={1.8} className="qv-biz-ic" />
          <h3>{title}</h3>
          <Icon name="arrow" size={18} className="qv-biz-go" />
        </span>
        <span className="qv-sr">{blurb} Get started.</span>
      </Link>
    </Reveal>
  );
}

export function FeatureCard({ icon, title, text, delay }) {
  return (
    <Reveal as="article" delay={delay} className="qv-feature">
      <Icon name={icon} size={40} strokeWidth={1.7} className="qv-feature-ic" />
      <h3>{title}</h3>
      <p>{text}</p>
    </Reveal>
  );
}

const rupees = (n) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export function PricingCard({ plan, yearly, discount, delay }) {
  const price = plan.monthly == null ? null : plan.monthly * (yearly ? 1 - discount : 1);
  return (
    <Reveal as="article" delay={delay} className={`qv-plan${plan.recommended ? ' qv-plan-rec' : ''}`} aria-label={`${plan.name} plan`}>
      {plan.recommended && <span className="qv-plan-tag">Most Popular</span>}
      <h3>{plan.name}</h3>
      <p className="qv-plan-for">{plan.for}</p>
      <div className="qv-plan-price">
        {price == null ? <b>Contact us</b> : <><b>{rupees(price)}</b><span>/ month</span></>}
      </div>
      <p className="qv-plan-billed">{price == null ? 'Tailored to your business' : yearly ? `Billed yearly · ${rupees(price * 12)} / year` : 'Billed monthly · cancel anytime'}</p>
      <ul className="qv-plan-list">
        {plan.highlights.map((h) => (
          <li key={h}><Icon name="check" size={17} strokeWidth={2.6} className="qv-plan-mark" />{h}</li>
        ))}
      </ul>
      <Button to="/signup" variant={plan.recommended ? 'primary' : 'outline'} block>{plan.cta}</Button>
    </Reveal>
  );
}
