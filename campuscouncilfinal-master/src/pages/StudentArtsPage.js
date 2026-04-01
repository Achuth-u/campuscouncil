import React from 'react';
import StudentEventsPage from './StudentEventsPage';

export default function StudentArtsPage() {
  return (
    <StudentEventsPage
      forcedCategory={['Workshops/Seminar', 'Fest/College Day', 'Technical']}
      titleOverride="Workshops & Technical Events"
    />
  );
}
