import Pagination from '../Pagination';
import PeopleTable from './PeopleTable';
import PersonHeader from './PersonHeader';
import TotalCards from './TotalCards';
import EntriesTable from './EntriesTable';

/** Everything the report found: who gave and recovered what, then every entry. */
const ReportResults = ({ data, totals, salesperson, createdBy, selectedName, range, onPerson, onPage }) => {
    const rows = data.rows || [];
    const byPerson = data.by_person || [];
    // Everyone: the table carries the totals. One person (or no breakdown): the cards do. Never both.
    const showTable = !salesperson && !createdBy && byPerson.length > 0;

    return (
        <>
            {showTable && <PeopleTable people={byPerson} totals={totals} range={range} onPick={onPerson} />}

            {createdBy && <PersonHeader name={selectedName} range={range} onClear={() => onPerson('')} />}

            {!showTable && <TotalCards totals={totals} />}

            <EntriesTable rows={rows} salesperson={salesperson} />
            <Pagination pagination={data.pagination} onPageChange={onPage} noun="entries" />
        </>
    );
};

export default ReportResults;
