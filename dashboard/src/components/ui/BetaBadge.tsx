/** "Beta" tag: this part of the dashboard is still being tested. */
export const BetaBadge: React.FC<{ large?: boolean }> = ({ large = false }) => (
  <span className={`beta-badge ${large ? 'beta-badge-lg' : ''}`} title="Beta: still being tested">
    Beta
  </span>
);

/** One line at the top of a Beta page. */
export const BetaNote: React.FC = () => (
  <p className="beta-note" role="note">
    <span className="beta-badge beta-badge-lg">Beta</span>
    <span>This part is still being tested. Some stars or comments may be missing or a little late.</span>
  </p>
);
