import { type ReactNode, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Footer } from '../Footer';
import { useConfig } from '../session';
import { Brand } from '../ui';

// These describe what the software really does; change them together with it. Have them reviewed by a lawyer.
const UPDATED = '24 December 2026';
const A = ({ to, children }: { to: string; children: ReactNode }) => <Link to={to} className="text-text underline">{children}</Link>;
const List = ({ items }: { items: ReactNode[] }) => <ul className="grid list-disc gap-2 pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;
const Doc = ({ title, children, dated = true }: { title: string; children: ReactNode; dated?: boolean }) => {
  useEffect(() => { document.title = `${title} | TREND WITH US`; return () => { document.title = 'TREND WITH US'; }; }, [title]);
  return <div className="mx-auto max-w-2xl px-5 py-8"><Link to="/" className="inline-flex min-h-11 items-center"><Brand /></Link><main className="mt-8 grid gap-4 leading-relaxed text-muted [&_h2]:mt-4 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-text"><div><h1 className="text-3xl font-bold text-text">{title}</h1>{dated && <p className="mt-2 text-sm">Last updated {UPDATED}</p>}</div>{children}</main><Footer className="mt-12" /></div>;
};

/** Settings in the admin win; the company's published details are used until they are filled in. */
function useSupport() {
  const s = useConfig().data?.settings;
  return { email: (s?.['support.email'] as string) || 'info@kvkmsolutions.com', phone: (s?.['support.phone'] as string) || '+91 90142 46844' };
}
function Mail() { const { email } = useSupport(); return <a className="break-all text-text underline" href={`mailto:${email}`}>{email}</a>; }
function Phone() { const { phone } = useSupport(); return <a className="text-text underline" href={`tel:${phone.replace(/[^+\d]/g, '')}`}>{phone}</a>; }
const Address = () => <address className="not-italic text-text">KVKM SOLUTIONS PVT LTD<br />Venkateswara Nagar, Mahendra Nagar<br />Gollapudi, Vijayawada<br />Andhra Pradesh 521225, India</address>;
const Reach = () => <p>Write to <Mail />, call <Phone />, or use Support in your profile.</p>;

export const About = () => <Doc title="About us" dated={false}>
  <p>TREND WITH US helps you bring the videos and images you own, or are allowed to use, into one tidy place on the web and on Android.</p>
  <p>It is made and run by KVKM SOLUTIONS PVT LTD, a design and technology company in Vijayawada, India.</p>
  <h2>What you can do</h2><List items={['Save media from direct file links, one at a time or from a list.', 'Add original files from your device, such as your own creator exports.', 'Keep videos and images in galleries and save them to any device.']} />
  <h2>What we stand for</h2><p>Creators decide where their work goes. You confirm your right to every item you add, and we do not download from services that do not permit it. Read <A to="/copyright">Copyright and acceptable use</A>.</p>
  <h2>Contact</h2><Reach />
</Doc>;

export const Contact = () => <Doc title="Contact us" dated={false}>
  <h2>Email</h2><p><Mail /></p>
  <h2>Phone</h2><p><Phone /></p>
  <h2>Address</h2><Address />
  <h2>Already a customer?</h2><p>Sign in and open <A to="/profile/support">Support</A> in your profile, so we can see which account you mean. For a payment, include the payment reference shown under Premium. Never send us your password, card number, UPI PIN or a one-time code. We will not ask for them.</p>
  <h2>Complaints</h2><p>Write to the email address above with the subject "Complaint". For copyright, see <A to="/copyright">how to report your work</A>.</p>
</Doc>;

export function Privacy() {
  const keep = useConfig().data?.settings['media.retentionDays'];
  return <Doc title="Privacy Policy">
    <p>This policy covers the TREND WITH US website and app, operated by KVKM SOLUTIONS PVT LTD ("we").</p>
    <h2>What we store</h2><List items={[
      'Account: your name, email and a protected form of your password that we cannot read.',
      'Media: the links you add, the rights you confirm, and the files you save.',
      'Use: your download counts and history.',
      'Payments: plan, amount, status and Razorpay\'s reference. We never see your card number or UPI PIN.',
      'Support: the messages you send us.',
      'Security: the devices you sign in with, their IP address, and technical logs.',
      'Connected accounts: if you connect Facebook, the names and ids of the Pages and Instagram accounts you share, your Facebook id for our app, and encrypted access keys.',
    ]} />
    <h2>Why we use it</h2><p>To run your account, apply plan limits, take payments, keep the service secure, answer you, and meet our legal duties. We do not sell your personal data.</p>
    <h2>Who else is involved</h2><List items={[
      'Hostinger hosts the service, its database and your files. The servers are currently in the United States, so your data is processed outside India.',
      'Razorpay processes payments under its own privacy policy.',
      'If you choose to use them: Google confirms your sign-in, Meta shares your own Facebook Page and Instagram media with us, a preview of a public post is played by its platform, and Firebase delivers notifications to the app.',
    ]} />
    <p>We may also disclose data when the law requires it.</p>
    <h2>How long we keep it</h2><p>Saved files are deleted {keep ? `after ${keep} days` : 'after the period shown in the app'}, or sooner if you delete them. Other data stays until you delete your account. Payment records are then kept for accounting without your name or email. Backup copies may remain for a limited time.</p>
    <h2>Your choices</h2><List items={[
      <>Download a copy of your data in <A to="/profile/privacy">Privacy and your data</A>.</>,
      <>Delete your account there too. See <A to="/delete-account">what is deleted</A>.</>,
      'Ask us to correct your details, or withdraw a permission you gave.',
      'Disconnect a Facebook Page or Instagram account at any time, which erases its access key.',
    ]} />
    <h2>Security</h2><p>Connections are encrypted, passwords are stored in a protected form, and account keys are encrypted. No service can promise perfect security, so use a password you use nowhere else.</p>
    <h2>Children</h2><p>The service is for people aged 18 or over. If you believe a child has an account, tell us and we will remove it.</p>
    <h2>Changes</h2><p>We will update this page and its date when something changes.</p>
    <h2>Contact and complaints</h2><Reach /><Address />
  </Doc>;
}

export const Terms = () => <Doc title="Terms of Use">
  <p>These terms are an agreement between you and KVKM SOLUTIONS PVT LTD for the TREND WITH US website and app. By creating an account, you accept them.</p>
  <h2>Your account</h2><p>You must be 18 or over. Give correct details, keep your password private, and tell us if someone else uses your account.</p>
  <h2>Only media you may use</h2><p>Add only media that you made, are licensed to use, or that is in the public domain. You confirm this each time, and you are responsible for it. Your media stays yours; you allow us to store and process it only to provide the service. <A to="/copyright">Copyright and acceptable use</A> is part of these terms.</p>
  <h2>Sources that forbid downloads</h2><p>We do not download from services that do not permit it. No plan changes that.</p>
  <h2>Plans</h2><p>Prices are in Indian rupees and are shown before you pay. A paid plan lasts 24 hours for each day bought and does not renew by itself. Daily limits reset at midnight, India time. Only successful downloads count. Unlimited plans follow the fair-use limit shown with the plan.</p>
  <h2>Payment, delivery and refunds</h2><p>Razorpay processes payments. See the <A to="/delivery-policy">Delivery Policy</A> and the <A to="/refund-policy">Refund and Cancellation Policy</A>.</p>
  <h2>Files are kept for a limited time</h2><p>Save anything you need to your own device before its expiry date. This service is not a backup.</p>
  <h2>Suspension</h2><p>We may limit or close an account that breaks these terms, harms the service or infringes someone's rights. You can close yours at any time.</p>
  <h2>The service</h2><p>We work to keep the service available, but it may be interrupted for maintenance or by things outside our control. To the extent the law allows, we are not liable for indirect losses, and our total liability is limited to what you paid us in the 12 months before the claim. Nothing here removes rights that the law gives you as a consumer.</p>
  <h2>Law</h2><p>Indian law applies. Courts in Vijayawada, Andhra Pradesh have jurisdiction, unless consumer law lets you go elsewhere.</p>
  <h2>Changes</h2><p>We may update these terms and will change the date above. A change does not affect time you have already paid for.</p>
  <h2>Contact</h2><Reach />
</Doc>;

export const Refunds = () => <Doc title="Refund and Cancellation Policy">
  <h2>Cancelling</h2><p>Plans never renew by themselves, so there is nothing to stop. Cancelling a plan turns off its reminders, and your paid time runs to its end.</p>
  <h2>When we refund</h2><p>We refund the full payment when:</p><List items={['you were charged but the plan did not start;', 'you were charged twice for the same purchase; or', 'a fault on our side kept you from using the plan, and we could not fix it.']} />
  <p>Otherwise, a plan that has started is not refundable, because it is a digital service that is available at once. Links refused by our <A to="/copyright">acceptable use rules</A> are not a fault. Your rights under consumer law are not affected.</p>
  <h2>How to ask</h2><p>Contact us within 7 days of paying, with the email on your account and the payment reference shown under Premium. You can use <A to="/profile/support">Support</A> in your profile, or write to <Mail />.</p>
  <h2>How you are paid back</h2><p>Approved refunds go to your original payment method through Razorpay. Banks usually take 5 to 7 working days to show them. The refunded plan time is removed from your account.</p>
  <h2>Failed payments</h2><p>If money left your account but the payment failed, your bank normally returns it by itself. If it does not, contact us.</p>
</Doc>;

export const Delivery = () => <Doc title="Delivery Policy">
  <p>TREND WITH US is a digital service. We do not ship anything, and there are no delivery charges.</p>
  <h2>When a plan starts</h2><p>Your plan normally starts within a few seconds of a successful payment. You can see it under <A to="/premium">Premium</A>, and we send a notification in your account. If you already have the same plan, the new days are added to it.</p>
  <h2>If it does not start</h2><p>Some banks take longer to confirm. Wait a few minutes and refresh the page before paying again. If the plan is still not active, contact us with your payment reference and we will start it or refund you.</p>
  <h2>Contact</h2><Reach />
</Doc>;

export const Copyright = () => <Doc title="Copyright and Acceptable Use">
  <h2>What you may add</h2><List items={['Media you created.', 'Media you have a licence or written permission to use.', 'Media in the public domain.']} />
  <h2>What is not allowed</h2><List items={['Downloading or sharing someone else\'s work without permission.', 'Getting around a platform\'s rules, copy protection or our limits.', 'Media that is illegal, sexually exploits anyone, or invades someone\'s privacy.', 'Attacking the service, or using someone else\'s account.']} />
  <h2>Links from other platforms</h2><p>We refuse download links from services that do not permit it, such as YouTube, Instagram, TikTok and Facebook. For your own media, connect your Facebook Page or Instagram professional account where that is offered, or use the platform's own export and add the file under My files.</p>
  <h2>Report your work</h2><p>If your work was saved here without permission, write to <Mail /> with the subject "Copyright" and include:</p><List items={['your name and how to reach you;', 'what the work is, and proof that it is yours or that you act for the owner;', 'the link or other details that help us find the copy; and', 'a statement that the information is true and the use was not permitted.']} />
  <p>We review reports, remove media that infringes, and may close accounts that do it repeatedly. If your media was removed by mistake, reply to us with proof of your rights.</p>
</Doc>;

export const Cookies = () => <Doc title="Cookie Policy">
  <h2>What we use</h2><p>We set one necessary cookie to keep you signed in. Scripts on the page cannot read it, and it is removed when you sign out. We do not set advertising or tracking cookies.</p>
  <h2>Other services</h2><p>Razorpay may set its own cookies when you open the payment window, and Google may do so if you use Google sign-in. When you press "Show preview", the platform of that post (YouTube, Facebook, Instagram, X or LinkedIn) loads its player and may do the same. They use them for security and to complete your request, under their own policies.</p>
  <h2>Your choice</h2><p>You can block or delete cookies in your browser. Without the sign-in cookie, you will have to sign in again each time.</p>
</Doc>;

export const DeleteAccount = () => { const request = useSearchParams()[0].get('request'); return <Doc title="Delete your account">
  {request && /^[a-z0-9]{32}$/.test(request) && <><h2>Your Facebook data request</h2><p>We erase the connection, and the media imported through it, as soon as Facebook sends us your request. Your confirmation code is <strong className="break-all text-text">{request}</strong>. Your TREND WITH US account stays open unless you delete it below.</p></>}
  <h2>Do it yourself</h2><ol className="grid list-decimal gap-2 pl-5"><li>Sign in on the website or in the app.</li><li>Open Profile, then <A to="/profile/privacy">Privacy and your data</A>.</li><li>Download a copy of your data first if you want one.</li><li>Choose to delete your account and confirm.</li></ol>
  <p>It happens at once and cannot be undone. Any paid time left on your plan is lost.</p>
  <h2>If you cannot sign in</h2><p>Write to <Mail /> from the email address on your account, with the subject "Delete my account". We will check that the account is yours before deleting it.</p>
  <h2>What is deleted</h2><p>Your name, email, password, saved files, links, download history, connected accounts, notifications, support messages and signed-in devices.</p>
  <h2>Facebook and Instagram only</h2><p>To remove just what came from Facebook or Instagram, open your Facebook settings, find Apps and websites, choose TREND WITH US, and ask for your data to be deleted. To stop access but keep your saved files, disconnect the account in <A to="/profile/settings">Settings</A>.</p>
  <h2>What is kept</h2><p>Payment and plan records, without your name or email, because we need them for accounting. Backup copies may remain for a limited time.</p>
</Doc>; };
