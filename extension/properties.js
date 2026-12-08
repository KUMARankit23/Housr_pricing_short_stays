// EDIT ME. keywords are matched (lowercase) against the page title, heading and URL.
// If a page uses a different name, add its words here or just pick the property in the popup.
const PROPERTIES = [
  { name: "Housr Q City",                 city: "Hyderabad", keywords: ["q city", "qcity"] },
  { name: "Housr Wakad",                  city: "Pune",      keywords: ["wakad"] },
  { name: "HSR-1",                        city: "Bangalore", keywords: ["hsr"] },
  { name: "Housr 78 Madhapur",            city: "Hyderabad", keywords: ["madhapur"] },
  { name: "Housr 38 Kondapur",            city: "Hyderabad", keywords: ["kondapur"] },
  { name: "Vizag",                        city: "Vizag",     keywords: ["vizag", "visakhapatnam"] },
  { name: "Housr Coliving South City-I",  city: "Gurugram",  keywords: ["south city"] },
  { name: "Housr 38 Medanta",             city: "Gurugram",  keywords: ["medanta"] },
  { name: "Housr Sector 42",              city: "Gurugram",  keywords: ["sector 42", "sector-42"] },
  { name: "Housr Phase 1",                city: "Gurugram",  keywords: ["phase 1", "phase-1"] },
  { name: "Housr 49 Spaze IT",            city: "Gurugram",  keywords: ["spaze"] },
  { name: "Housr 50 Sia Life",            city: "Hyderabad", keywords: ["sia life", "sialife"] },
  { name: "Housr 36 Coliving",            city: "Bangalore", keywords: ["36 coliving", "housr 36"] }
];
if (typeof module !== "undefined") module.exports = PROPERTIES;
