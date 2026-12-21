import { Link } from "react-router-dom";
import type { ReactNode } from "react";

export function TopBar({ children }: { children?: ReactNode }) {
  return (
    <header className="topbar">
      <Link to="/" className="brand" aria-label="Lodgic home">
        <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="Lodgic" height={24} />
      </Link>
      <nav className="topbar-actions">{children}</nav>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="footer">
      <p>
        Lodgic reads public records from <a href="https://opendata.cityofnewyork.us" target="_blank" rel="noreferrer">NYC Open Data</a> (311 complaints, city inspector violations, building registrations, PLUTO). Owner links go to{" "}
        <a href="https://whoownswhat.justfix.org" target="_blank" rel="noreferrer">JustFix's Who Owns What</a>. Built with ideas and data work from the{" "}
        <a href="https://github.com/nycdb/nycdb" target="_blank" rel="noreferrer">nycdb</a> project. Records can lag by a few days; check anything important with the city.
      </p>
      <p className="caption">Lodgic isn't affiliated with the City of New York or JustFix. It doesn't give legal advice.</p>
    </footer>
  );
}
