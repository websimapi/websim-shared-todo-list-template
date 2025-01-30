const { useState, useEffect, useMemo } = React;

function App() {
  const [room] = useState(() => new WebsimSocket());
  const [activeTab, setActiveTab] = useState('my');
  const [newTodoList, setNewTodoList] = useState(null);
  
  const lists = React.useSyncExternalStore(
    room.collection('todolist').subscribe,
    room.collection('todolist').getList
  );
  
  const username = useMemo(async () => {
    const user = await window.websim.getUser();
    return user?.username;
  }, []);

  const filteredLists = lists.filter(list => {
    if (activeTab === 'my') {
      return list.creator === username;
    } else {
      return list.assignees?.includes(username);
    }
  });

  return (
    <div className="container">
      <div className="header">
        <h1>Shared Todo Lists</h1>
        <button onClick={() => setNewTodoList({})}>Create New List</button>
      </div>

      <div className="tabs">
        <div 
          className={`tab ${activeTab === 'my' ? 'active' : ''}`}
          onClick={() => setActiveTab('my')}
        >
          My Lists
        </div>
        <div 
          className={`tab ${activeTab === 'assigned' ? 'active' : ''}`}
          onClick={() => setActiveTab('assigned')}
        >
          Assigned to Me
        </div>
      </div>

      {filteredLists.map(list => (
        <TodoList key={list.id} list={list} room={room} username={username} />
      ))}

      {newTodoList && (
        <NewTodoList 
          onClose={() => setNewTodoList(null)}
          room={room}
          username={username}
        />
      )}
    </div>
  );
}

function TodoList({ list, room, username }) {
  const items = React.useSyncExternalStore(
    room.collection('todoitem').filter({ listId: list.id }).subscribe,
    room.collection('todoitem').filter({ listId: list.id }).getList
  );

  const toggleItem = async (item) => {
    if (!list.assignees?.includes(username)) return;
    
    await room.collection('todoitem').update(item.id, {
      completed: !item.completed
    });
  };

  const addItem = async (e) => {
    if (e.key !== 'Enter' || !e.target.value.trim()) return;
    if (username !== list.creator) return;

    await room.collection('todoitem').create({
      listId: list.id,
      text: e.target.value.trim(),
      completed: false,
      created_at: new Date().toISOString()
    });

    e.target.value = '';
  };

  return (
    <div className="card">
      <h2>{list.title}</h2>
      <div className="user-list">
        {list.assignees?.map(assignee => (
          <div key={assignee} className="user-chip">
            <img src={`https://images.websim.ai/avatar/${assignee}`} alt={assignee} />
            @{assignee}
          </div>
        ))}
      </div>
      {username === list.creator && (
        <input
          type="text"
          placeholder="Add new item..."
          onKeyUp={addItem}
        />
      )}
      {items.sort((a, b) => new Date(a.created_at) - new Date(b.created_at)).map(item => (
        <div 
          key={item.id}
          className={`todo-item ${item.completed ? 'completed' : ''}`}
        >
          <input
            type="checkbox"
            checked={item.completed}
            onChange={() => toggleItem(item)}
            disabled={!list.assignees?.includes(username)}
          />
          {item.text}
        </div>
      ))}
    </div>
  );
}

function NewTodoList({ onClose, room, username }) {
  const [title, setTitle] = useState('');
  const [assignees, setAssignees] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [tab, setTab] = useState('followers');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const fetchUsers = async () => {
      setLoading(true);
      try {
        if (tab === 'search' && searchTerm) {
          const response = await fetch(`/api/v1/users/${searchTerm}`);
          const data = await response.json();
          if (data.user) {
            setSearchResults([data.user]);
          }
        } else {
          const endpoint = tab === 'followers' ? 'followers' : 'following';
          let allUsers = [];
          let cursor = null;
          
          // Keep fetching until we have all users
          do {
            const queryParams = new URLSearchParams({
              first: 100 // Max allowed per request
            });
            
            if (cursor) {
              queryParams.set('after', cursor);
            }
            
            const response = await fetch(`/api/v1/user/${endpoint}?${queryParams}`);
            const data = await response.json();
            
            const users = data[endpoint].data.map(item => {
              if (tab === 'followers') {
                return item.follow.user; // For followers
              } else {
                return item.follow.user; // For following
              }
            }).filter(user => user.username !== username); // Filter out the current user
            
            allUsers = [...allUsers, ...users];
            
            // Check if there's more data to fetch
            const meta = data[endpoint].meta;
            if (meta.has_next_page) {
              cursor = meta.end_cursor;
            } else {
              cursor = null;
            }
          } while (cursor);
          
          const uniqueUsers = allUsers.filter((user, index, self) =>
            index === self.findIndex((u) => u.username === user.username)
          );
          
          setSearchResults(uniqueUsers);
        }
      } catch (error) {
        console.error('Error fetching users:', error);
        setSearchResults([]);
      } finally {
        setLoading(false);
      }
    };

    fetchUsers();
  }, [tab, searchTerm, username]);

  const createList = async () => {
    if (!title.trim()) return;

    await room.collection('todolist').create({
      title: title.trim(),
      creator: username,
      assignees: [...assignees],
      created_at: new Date().toISOString()
    });

    onClose();
  };

  const addAssignee = (user) => {
    if (!assignees.includes(user.username)) {
      setAssignees([...assignees, user.username]);
    }
  };

  const removeAssignee = (username) => {
    setAssignees(assignees.filter(a => a !== username));
  };

  return (
    <div className="card">
      <h2>Create New Todo List</h2>
      <input
        type="text"
        placeholder="List title..."
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />

      <div className="tabs">
        <div 
          className={`tab ${tab === 'followers' ? 'active' : ''}`}
          onClick={() => setTab('followers')}
        >
          Followers
        </div>
        <div 
          className={`tab ${tab === 'following' ? 'active' : ''}`}
          onClick={() => setTab('following')}
        >
          Following
        </div>
        <div 
          className={`tab ${tab === 'search' ? 'active' : ''}`}
          onClick={() => setTab('search')}
        >
          Search
        </div>
      </div>

      {tab === 'search' && (
        <input
          type="search"
          placeholder="Search users..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
        />
      )}

      <div className="user-list">
        {assignees.map(assignee => (
          <div key={assignee} className="user-chip">
            <img src={`https://images.websim.ai/avatar/${assignee}`} alt={assignee} />
            @{assignee}
            <button onClick={() => removeAssignee(assignee)}>&times;</button>
          </div>
        ))}
      </div>

      <div className="user-search-results">
        {loading ? (
          <div className="loading">Loading users...</div>
        ) : (
          searchResults.map(user => (
            <div 
              key={user.id}
              className="user-search-item"
              onClick={() => addAssignee(user)}
            >
              <img src={user.avatar_url || `https://images.websim.ai/avatar/${user.username}`} alt={user.username} />
              @{user.username}
            </div>
          ))
        )}
      </div>

      <div style={{ marginTop: '1rem' }}>
        <button onClick={createList} disabled={!title.trim() || !assignees.length}>
          Create List
        </button>
        <button onClick={onClose} style={{ marginLeft: '0.5rem', background: 'none', color: 'var(--text)' }}>
          Cancel
        </button>
      </div>
    </div>
  );
}

ReactDOM.render(<App />, document.getElementById('root'));