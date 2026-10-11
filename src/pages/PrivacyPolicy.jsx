import { Link } from 'react-router-dom';
import usePageMeta from '../hooks/usePageMeta';

export default function PrivacyPolicy() {
  usePageMeta('Privacy Policy', 'How TheStrandBrand handles account, order, delivery, and optional analytics information.');

  return (
    <div className="container section content-page">
      <h1>Privacy Policy</h1>
      <p>Last updated 11 October 2026.</p>

      <h2>Who we are</h2>
      <p>TheStrandBrand, 2nd Circular Road, Cantonments, Accra, Ghana ("we", "us"), operates this store. We are the data controller for the personal information described here. Contact: <a href="mailto:thestrandbrand26@gmail.com">thestrandbrand26@gmail.com</a> or the <Link to="/contact">Contact page</Link>. We follow the Ghana Data Protection Act, 2012 (Act 843).</p>

      <h2>Information we collect</h2>
      <ul>
        <li>Account details (name, email, password, handled by Supabase Auth, we never see your password in readable form)</li>
        <li>Delivery details (name, phone number, address, city/region)</li>
        <li>Order details (items, amounts, status, delivery estimate)</li>
        <li>Payment status and reference (card or mobile money details are entered with Paystack and never stored by us)</li>
        <li>Messages you send us</li>
        <li>Technical and error information (page, browser type, error messages) to keep the site working</li>
        <li>Optional analytics (only if you accept)</li>
      </ul>
      <p>You can order as a guest; we still keep the order details above.</p>

      <h2>Why we use it and our lawful basis</h2>
      <ul>
        <li>To take, pay for, prepare and deliver orders (contract)</li>
        <li>To send order messages by SMS and email such as confirmation, packaged, out for delivery, delivered (contract)</li>
        <li>To tell you if a site problem affects your order (our legitimate interest in serving you)</li>
        <li>To keep accounts secure, prevent fraud and fix errors (legitimate interest)</li>
        <li>To keep business, tax and accounting records (legal obligation)</li>
        <li>Optional analytics (your consent)</li>
      </ul>
      <p>We do not sell your personal information. We do not use it for advertising profiles. We only send marketing messages if you ask for them, and you can stop at any time.</p>

      <h2>Who we share it with</h2>
      <p>Only service providers that help us run the store, under their own privacy terms:</p>
      <ul>
        <li>Supabase (database, accounts, files; EU region, Stockholm)</li>
        <li>Vercel (website hosting)</li>
        <li>Paystack (payments)</li>
        <li>SasuSync (SMS delivery; receives your phone number and message text)</li>
        <li>Brevo (email delivery; receives your email address and message)</li>
        <li>PostHog (optional analytics, only after consent; no name, email or phone)</li>
        <li>GitHub (runs our automated site-health checks; no customer details are stored there)</li>
        <li>Delivery riders or couriers (name, phone, address, only to deliver your order)</li>
      </ul>
      <p>We may disclose information where the law requires it or to protect our rights.</p>

      <h2>Transfers outside Ghana</h2>
      <p>Some providers store or process data outside Ghana, including in the European Union and elsewhere. We choose providers with security safeguards and only share what is needed for the service.</p>

      <h2>How long we keep it</h2>
      <p>Order, payment and delivery records: 6 years, for accounting and disputes. Account details: until you ask us to delete your account. Error logs: up to 12 months. Analytics: only while you consent. After that we delete or anonymise it.</p>

      <h2>Security</h2>
      <p>We use encrypted connections (HTTPS), access controls and row-level security on our database. Only authorised people can view order data. No system is 100% secure. If a breach affects your personal information we will notify you and the Data Protection Commission as the law requires.</p>

      <h2>Your rights</h2>
      <ul>
        <li>Be told what we hold about you and get a copy</li>
        <li>Correct it</li>
        <li>Ask us to delete it (except records we must keep by law)</li>
        <li>Object to or restrict some uses</li>
        <li>Withdraw consent any time (<Link to="/cookie-policy">Cookie Settings</Link>)</li>
        <li>Stop marketing messages (reply STOP or contact us)</li>
        <li>Complain to the Data Protection Commission (<a href="https://dpc.gov.gh/" target="_blank" rel="noreferrer">https://dpc.gov.gh/</a>)</li>
      </ul>
      <p>We reply within 30 days.</p>

      <h2>Cookies and local storage</h2>
      <p>We use browser storage for your cart, sign-in and cookie choice. Optional analytics runs only if you accept. Manage this in <Link to="/cookie-policy">Cookie Settings</Link>.</p>

      <h2>Children</h2>
      <p>Our store is for adults aged 18 and over. We do not knowingly collect information from children.</p>

      <h2>Changes</h2>
      <p>We will update this page and the date above when this policy changes.</p>
    </div>
  );
}