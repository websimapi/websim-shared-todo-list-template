const { useState, useEffect, useMemo } = React;

function App() {
  const [room] = useState(() => new WebsimSocket());
  const [activeTab, setActiveTab] = useState('my');
  const [newTodoList, setNewTodoList] = useState(null);
  const [currentUsername, setCurrentUsername] = useState(null);
  
  const lists = React.useSyncExternalStore(
    room.collection('todolist').subscribe,
    room.collection('todolist').getList
  );

  // Fetch username on mount
  useEffect(() => {
    async function fetchUsername() {
      const user = await window.websim.getUser();
      setCurrentUsername(user?.username);
    }
    fetchUsername();
  }, []);

  const filteredLists = lists.filter(list => {
    if (!currentUsername) return false;
    
    if (activeTab === 'my') {
      return list.creator === currentUsername;
    } else {
      return list.assignees?.includes(currentUsername);
    }
  });

  // Sort lists by creation date, newest first
  const sortedLists = filteredLists.sort((a, b) => 
    new Date(b.created_at) - new Date(a.created_at)
  );

  if (!currentUsername) {
    return <div className="container">Loading...</div>;
  }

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

      {sortedLists.length === 0 && (
        <div className="card empty-state">
          {activeTab === 'my' ? 
            "You haven't created any todo lists yet" :
            "No todo lists are assigned to you"
          }
        </div>
      )}

      {sortedLists.map(list => (
        <TodoList 
          key={list.id} 
          list={list} 
          room={room} 
          username={currentUsername} 
        />
      ))}

      {newTodoList && (
        <NewTodoList 
          onClose={() => setNewTodoList(null)}
          room={room}
          username={currentUsername}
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
  const [searchResults, setSearchResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [manualUsername, setManualUsername] = useState('');

  useEffect(() => {
    const fetchUsers = async () => {
      setLoading(true);
      try {
        let allUsers = [];
        let cursor = null;
        
        do {
          const queryParams = new URLSearchParams({
            first: 100
          });
          
          if (cursor) {
            queryParams.set('after', cursor);
          }
          
          const response = await fetch(`/api/v1/user/following?${queryParams}`);
          const data = await response.json();
          const users = data.following.data.map(item => item.follow.user);
          
          allUsers = [...allUsers, ...users];
          
          if (data.following.meta.has_next_page) {
            cursor = data.following.meta.end_cursor;
          } else {
            cursor = null;
          }
        } while (cursor);
        
        setSearchResults(allUsers);
      } catch (error) {
        console.error('Error fetching users:', error);
        setSearchResults([]);
      } finally {
        setLoading(false);
      }
    };

    fetchUsers();
  }, []);

  const filteredUsers = searchResults.filter(user => 
    user.username.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const createList = async () => {
    if (!title.trim()) return;

    const newList = await room.collection('todolist').create({
      title: title.trim(),
      creator: username,
      assignees: [...assignees],
      created_at: new Date().toISOString()
    });

    room.collection('todolist').subscribe(() => {});
    onClose();
  };

  const addAssignee = (user) => {
    if (!assignees.includes(user.username)) {
      setAssignees([...assignees, user.username]);
    }
  };

  const addManualAssignee = (e) => {
    e.preventDefault();
    if (manualUsername.trim() && !assignees.includes(manualUsername.trim())) {
      setAssignees([...assignees, manualUsername.trim()]);
      setManualUsername('');
    }
  };

  const removeAssignee = (username) => {
    setAssignees(assignees.filter(a => a !== username));
  };

  return (
    <div className="modal-overlay">
      <div className="modal-card">
        <h2>Create New Todo List</h2>
        <input
          type="text"
          placeholder="List title..."
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />

        <h3>Assign Users</h3>
        <div className="user-list">
          {assignees.map(assignee => (
            <div key={assignee} className="user-chip">
              <img src={`https://images.websim.ai/avatar/${assignee}`} alt={assignee} />
              @{assignee}
              <button onClick={() => removeAssignee(assignee)}>&times;</button>
            </div>
          ))}
        </div>

        <form onSubmit={addManualAssignee} className="manual-username-form">
          <input
            type="text"
            placeholder="Manually enter username..."
            value={manualUsername}
            onChange={(e) => setManualUsername(e.target.value)}
          />
          <button type="submit" className="add-button">Add</button>
        </form>

        <h3>Search Following</h3>
        <input
          type="text"
          placeholder="Search following..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="search-input"
        />

        <div className="user-search-results">
          {loading ? (
            <div className="loading">Loading users...</div>
          ) : filteredUsers.length === 0 ? (
            <div className="no-results">No users found</div>
          ) : (
            filteredUsers.map(user => (
              <div 
                key={user.id}
                className={`user-search-item ${assignees.includes(user.username) ? 'selected' : ''}`}
                onClick={() => addAssignee(user)}
              >
                <img src={user.avatar_url || `https://images.websim.ai/avatar/${user.username}`} alt={user.username} />
                @{user.username}
                {assignees.includes(user.username) && (
                  <span className="checkmark">✓</span>
                )}
              </div>
            ))
          )}
        </div>

        <div className="modal-actions">
          <button onClick={createList} disabled={!title.trim() || !assignees.length}>
            Create List
          </button>
          <button onClick={onClose} className="cancel-button">
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

ReactDOM.render(<App />, document.getElementById('root'));