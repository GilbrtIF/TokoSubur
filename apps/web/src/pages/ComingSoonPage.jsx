import PropTypes from 'prop-types';
import { Construction } from 'lucide-react';

function ComingSoonPage({ title, description }) {
  return (
    <div className="mx-auto flex min-h-[60vh] w-full max-w-7xl items-center justify-center pb-10">
      <div className="max-w-lg rounded-2xl border border-gray-100 bg-white p-8 text-center shadow-[0_2px_10px_rgb(0,0,0,0.02)]">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-gray-100">
          <Construction size={27} className="text-gray-500" />
        </div>

        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-gray-400">
          In Development
        </p>

        <h1 className="text-2xl font-bold text-gray-900">{title}</h1>

        <p className="mt-3 text-sm leading-6 text-gray-500">{description}</p>

        <span className="mt-6 inline-flex rounded-full bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-700">
          Dalam Pengembangan
        </span>
      </div>
    </div>
  );
}

ComingSoonPage.propTypes = {
  title: PropTypes.string.isRequired,
  description: PropTypes.string.isRequired,
};

export default ComingSoonPage;