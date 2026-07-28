import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Mail, Lock, AlertCircle } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { RegisterData } from '../types/auth';

const RegisterPage: React.FC = () => {
  const [step, setStep] = useState(1);
  // Preselected from ?role= so the "Join as a researcher" link on the sign-in
  // page lands on the researcher form rather than making you switch.
  const [params] = useSearchParams();
  const [userType, setUserType] = useState<'patient' | 'researcher'>(
    params.get('role') === 'researcher' ? 'researcher' : 'patient',
  );
  const [formData, setFormData] = useState<RegisterData>({
    email: '',
    password: '',
    confirmPassword: '',
    firstName: '',
    lastName: '',
    userType: 'patient',
    phone: '',
    // Patient fields
    dateOfBirth: '',
    gender: '',
    cancerType: '',
    // Researcher fields
    title: '',
    company: '',
    specialization: '',
    licenseNumber: ''
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  
  const { register } = useAuth();
  const navigate = useNavigate();

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    });
  };

  const handleNext = () => {
    if (step === 1) {
      if (!formData.email || !formData.password || !formData.confirmPassword) {
        setError('Please fill in all required fields');
        return;
      }
      if (formData.password !== formData.confirmPassword) {
        setError('Passwords do not match');
        return;
      }
      setError('');
      setStep(2);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      await register({ ...formData, userType });
      navigate('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Registration failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-surface-0 flex flex-col justify-center py-12 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-surface-1 py-8 px-4 shadow-card sm:rounded-card sm:px-10">
          <div className="mb-8">
            <h2 className="text-center text-3xl font-extrabold text-fg-default">
              Create your account
            </h2>
            <p className="mt-2 text-center text-sm text-fg-muted">
              Join the medical research community
            </p>
          </div>

          {/* Progress Indicator */}
          <div className="flex justify-center mb-8">
            <div className="flex items-center space-x-4">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
                step >= 1 ? 'bg-accent-600 text-fg-on-accent' : 'bg-surface-3'
              }`}>
                1
              </div>
              <div className={`w-12 h-0.5 ${step >= 2 ? 'bg-accent-600' : 'bg-surface-3'}`} />
              <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
                step >= 2 ? 'bg-accent-600 text-fg-on-accent' : 'bg-surface-3'
              }`}>
                2
              </div>
            </div>
          </div>

          <form className="space-y-6" onSubmit={handleSubmit}>
            {step === 1 && (
              <div className="space-y-4">
                <div>
                  <label className="block text-sm font-medium text-fg-muted mb-2">
                    I am a
                  </label>
                  <div className="flex space-x-4">
                    <label className="flex items-center">
                      <input
                        type="radio"
                        name="userType"
                        value="patient"
                        checked={userType === 'patient'}
                        onChange={(e) => setUserType(e.target.value as 'patient' | 'researcher')}
                        className="mr-2 text-accent-600"
                      />
                      <span className="text-sm text-fg-muted">Patient</span>
                    </label>
                    <label className="flex items-center">
                      <input
                        type="radio"
                        name="userType"
                        value="researcher"
                        checked={userType === 'researcher'}
                        onChange={(e) => setUserType(e.target.value as 'patient' | 'researcher')}
                        className="mr-2 text-accent-600"
                      />
                      <span className="text-sm text-fg-muted">Researcher</span>
                    </label>
                  </div>
                </div>

                <div>
                  <label htmlFor="email" className="block text-sm font-medium text-fg-muted">
                    Email address
                  </label>
                  <div className="mt-1 relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <Mail className="h-5 w-5 text-fg-subtle" />
                    </div>
                    <input
                      id="email"
                      name="email"
                      type="email"
                      required
                      value={formData.email}
                      onChange={handleInputChange}
                      className="appearance-none rounded-control relative block w-full pl-10 pr-3 py-2 border border-line-strong placeholder:text-fg-subtle text-fg-default focus:outline-none focus:ring-accent-600 focus:border-accent-600 sm:text-sm"
                      placeholder="Enter your email"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="password" className="block text-sm font-medium text-fg-muted">
                    Password
                  </label>
                  <div className="mt-1 relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <Lock className="h-5 w-5 text-fg-subtle" />
                    </div>
                    <input
                      id="password"
                      name="password"
                      type="password"
                      required
                      value={formData.password}
                      onChange={handleInputChange}
                      className="appearance-none rounded-control relative block w-full pl-10 pr-3 py-2 border border-line-strong placeholder:text-fg-subtle text-fg-default focus:outline-none focus:ring-accent-600 focus:border-accent-600 sm:text-sm"
                      placeholder="Create a password"
                      autoComplete="new-password"
                    />
                  </div>
                  {/* State the rules before submission rather than after it.
                      These mirror Django's AUTH_PASSWORD_VALIDATORS exactly. */}
                  <ul className="mt-2 space-y-0.5 text-xs text-fg-muted">
                    <li className={formData.password.length >= 8 ? 'text-accent-700' : ''}>
                      At least 8 characters
                    </li>
                    <li>Not a common password, and not all numbers</li>
                    <li>Not too similar to your name or email</li>
                  </ul>
                </div>

                <div>
                  <label htmlFor="confirmPassword" className="block text-sm font-medium text-fg-muted">
                    Confirm Password
                  </label>
                  <div className="mt-1 relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <Lock className="h-5 w-5 text-fg-subtle" />
                    </div>
                    <input
                      id="confirmPassword"
                      name="confirmPassword"
                      type="password"
                      required
                      value={formData.confirmPassword}
                      onChange={handleInputChange}
                      className="appearance-none rounded-control relative block w-full pl-10 pr-3 py-2 border border-line-strong placeholder:text-fg-subtle text-fg-default focus:outline-none focus:ring-accent-600 focus:border-accent-600 sm:text-sm"
                      placeholder="Confirm your password"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleNext}
                  className="w-full flex justify-center py-2 px-4 border border-transparent text-sm font-medium rounded-control text-fg-on-accent bg-accent-600 hover:bg-accent-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-accent-600 transition-colors"
                >
                  Next Step
                </button>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="firstName" className="block text-sm font-medium text-fg-muted">
                      First Name
                    </label>
                    <input
                      id="firstName"
                      name="firstName"
                      type="text"
                      required
                      value={formData.firstName}
                      onChange={handleInputChange}
                      className="mt-1 appearance-none rounded-control relative block w-full px-3 py-2 border border-line-strong placeholder:text-fg-subtle text-fg-default focus:outline-none focus:ring-accent-600 focus:border-accent-600 sm:text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="lastName" className="block text-sm font-medium text-fg-muted">
                      Last Name
                    </label>
                    <input
                      id="lastName"
                      name="lastName"
                      type="text"
                      required
                      value={formData.lastName}
                      onChange={handleInputChange}
                      className="mt-1 appearance-none rounded-control relative block w-full px-3 py-2 border border-line-strong placeholder:text-fg-subtle text-fg-default focus:outline-none focus:ring-accent-600 focus:border-accent-600 sm:text-sm"
                    />
                  </div>
                </div>

                {userType === 'patient' ? (
                  <>
                    <div>
                      <label htmlFor="dateOfBirth" className="block text-sm font-medium text-fg-muted">
                        Date of Birth
                      </label>
                      <input
                        id="dateOfBirth"
                        name="dateOfBirth"
                        type="date"
                        required
                        value={formData.dateOfBirth}
                        onChange={handleInputChange}
                        className="mt-1 appearance-none rounded-control relative block w-full px-3 py-2 border border-line-strong text-fg-default focus:outline-none focus:ring-accent-600 focus:border-accent-600 sm:text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="gender" className="block text-sm font-medium text-fg-muted">
                        Gender
                      </label>
                      <select
                        id="gender"
                        name="gender"
                        required
                        value={formData.gender}
                        onChange={handleInputChange}
                        className="mt-1 block w-full px-3 py-2 border border-line-strong rounded-control text-fg-default focus:outline-none focus:ring-accent-600 focus:border-accent-600 sm:text-sm"
                      >
                        <option value="">Select gender</option>
                        <option value="male">Male</option>
                        <option value="female">Female</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="cancerType" className="block text-sm font-medium text-fg-muted">
                        Cancer Type (if applicable)
                      </label>
                      <input
                        id="cancerType"
                        name="cancerType"
                        type="text"
                        value={formData.cancerType}
                        onChange={handleInputChange}
                        placeholder="e.g., Breast Cancer, Lung Cancer"
                        className="mt-1 appearance-none rounded-control relative block w-full px-3 py-2 border border-line-strong placeholder:text-fg-subtle text-fg-default focus:outline-none focus:ring-accent-600 focus:border-accent-600 sm:text-sm"
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label htmlFor="title" className="block text-sm font-medium text-fg-muted">
                        Title
                      </label>
                      <input
                        id="title"
                        name="title"
                        type="text"
                        required
                        value={formData.title}
                        onChange={handleInputChange}
                        placeholder="e.g., Dr., PhD, MD"
                        className="mt-1 appearance-none rounded-control relative block w-full px-3 py-2 border border-line-strong placeholder:text-fg-subtle text-fg-default focus:outline-none focus:ring-accent-600 focus:border-accent-600 sm:text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="company" className="block text-sm font-medium text-fg-muted">
                        Institution/Company
                      </label>
                      <input
                        id="company"
                        name="company"
                        type="text"
                        required
                        value={formData.company}
                        onChange={handleInputChange}
                        className="mt-1 appearance-none rounded-control relative block w-full px-3 py-2 border border-line-strong placeholder:text-fg-subtle text-fg-default focus:outline-none focus:ring-accent-600 focus:border-accent-600 sm:text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="specialization" className="block text-sm font-medium text-fg-muted">
                        Specialization
                      </label>
                      <input
                        id="specialization"
                        name="specialization"
                        type="text"
                        required
                        value={formData.specialization}
                        onChange={handleInputChange}
                        placeholder="e.g., Oncology, Immunology"
                        className="mt-1 appearance-none rounded-control relative block w-full px-3 py-2 border border-line-strong placeholder:text-fg-subtle text-fg-default focus:outline-none focus:ring-accent-600 focus:border-accent-600 sm:text-sm"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label htmlFor="phone" className="block text-sm font-medium text-fg-muted">
                    Phone Number
                  </label>
                  <input
                    id="phone"
                    name="phone"
                    type="tel"
                    required
                    value={formData.phone}
                    onChange={handleInputChange}
                    className="mt-1 appearance-none rounded-control relative block w-full px-3 py-2 border border-line-strong placeholder:text-fg-subtle text-fg-default focus:outline-none focus:ring-accent-600 focus:border-accent-600 sm:text-sm"
                  />
                </div>

                <div className="flex space-x-4">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="flex-1 flex justify-center py-2 px-4 border border-line-strong text-sm font-medium rounded-control text-fg-muted bg-surface-1 hover:bg-surface-0 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-accent-600 transition-colors"
                  >
                    Back
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 flex justify-center py-2 px-4 border border-transparent text-sm font-medium rounded-control text-fg-on-accent bg-accent-600 hover:bg-accent-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-accent-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    {loading ? 'Creating Account...' : 'Create Account'}
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="flex items-center space-x-2 text-danger-solid text-sm">
                <AlertCircle className="h-4 w-4" />
                <span>{error}</span>
              </div>
            )}

            <div className="text-center">
              <span className="text-sm text-fg-muted">
                Already have an account?{' '}
                <Link to="/login" className="font-medium text-accent-600 hover:text-accent-600">
                  Sign in
                </Link>
              </span>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

export default RegisterPage;