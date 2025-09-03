import React, { useState, useEffect } from 'react';
import axios from 'axios';

export default function EmailAnalysis() {
  const [latestEmail, setLatestEmail] = useState(null);
  const [allEmails, setAllEmails] = useState([]);
  const [analysis, setAnalysis] = useState(null);
  const [loading, setLoading] = useState(false);

  // Fetch latest generated email
  const fetchLatestEmail = async () => {
    try {
      const res = await axios.get('/api/generate');
      setLatestEmail(res.data); // assuming res.data = { address, subject, token }
    } catch (err) {
      console.error('Failed to fetch latest email', err);
    }
  };

  // Fetch all generated emails safely
  const fetchAllEmails = async () => {
    try {
      const res = await axios.get('/api/generated');
      // Ensure it's always an array
      setAllEmails(Array.isArray(res.data) ? res.data : res.data?.data || []);
    } catch (err) {
      console.error('Failed to fetch all emails', err);
      setAllEmails([]);
    }
  };

  // Fetch both on load
  useEffect(() => {
    fetchLatestEmail();
    fetchAllEmails();
  }, []);

  // Fetch latest analyzed email
  const fetchAnalysis = async () => {
    setLoading(true);
    try {
      const res = await axios.get('/api/generated');
      setAnalysis(res.data);
    } catch (err) {
      console.error('Failed to fetch analysis', err);
      setAnalysis(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="container mx-auto p-4 font-sans">
      <h1 className="text-2xl font-bold mb-4">Email Analysis Tool</h1>

      <section className="mb-6">
        <h2 className="font-semibold">Step 1: Send a Test Email</h2>
        
        {latestEmail ? (
          <div className="bg-gray-100 p-3 rounded mt-2">
            <p><strong>Email Address:</strong> {latestEmail.email}</p>
            <p><strong>Subject:</strong> {latestEmail.subject}</p>
            <p><strong>Token:</strong> {latestEmail.token}</p>
          </div>
        ) : (
          <p>Generating test email...</p>
        )}

        <p className="text-sm text-gray-600 mt-1">
          Send an email from your own account to the above address with the given subject.
        </p>

        <h3 className="font-semibold mt-4">All Generated Emails</h3>
        {Array.isArray(allEmails) && allEmails.length > 0 ? (
          <ul className="bg-gray-50 border border-gray-200 p-3 rounded mt-2">
            {allEmails.map((email, idx) => (
              <li key={idx} className="mb-2">
                <p><strong>Email:</strong> {email.address}</p>
                <p><strong>Subject:</strong> {email.subject}</p>
                <p><strong>Token:</strong> {email.token}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-gray-600">No generated emails yet.</p>
        )}
      </section>

      <section>
        <h2 className="font-semibold mb-2">Step 2: View Analysis</h2>
        <button
          onClick={fetchAnalysis}
          className="bg-blue-600 text-white px-4 py-2 rounded hover:bg-blue-700"
        >
          Fetch Latest Analysis
        </button>

        {loading && <p className="mt-2">Loading...</p>}

        {analysis && (
          <div className="bg-green-50 border border-green-200 p-4 rounded mt-4">
            <h3 className="font-bold mb-2">Analysis Results</h3>
            <p><strong>From:</strong> {analysis.from}</p>
            <p><strong>Date:</strong> {analysis.date}</p>
            <p><strong>ESP Type:</strong> {analysis.esp}</p>

            <h4 className="font-semibold mt-3">Receiving Chain:</h4>
            <ol className="list-decimal ml-5 mt-1">
              {analysis?.receivingChain?.length > 0 ? (
                analysis.receivingChain.map((hop, idx) => (
                  <li key={idx}>
                    <p><strong>From:</strong> {hop.from || 'Unknown'}</p>
                    <p><strong>By:</strong> {hop.by || 'Unknown'}</p>
                  </li>
                ))
              ) : (
                <li>No receiving chain available</li>
              )}
            </ol>
          </div>
        )}

        {!loading && !analysis && (
          <p className="mt-2 text-gray-600">No analysis available yet.</p>
        )}
      </section>
    </div>
  );
}
