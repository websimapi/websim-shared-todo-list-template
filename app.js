const { useState, useEffect, useMemo } = React;

function App() {
  const [room] = useState(() => new WebsimSocket());
  const [activeTab, setActiveTab] = useState('my');
  const [newTodoList, setNewTodoList] = useState(null);
  const [currentUsername, setCurrentUsername] = useState(null);
  
  // Subscribe to todolist updates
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

  const filteredLists = useMemo(() => {
    return lists.filter(list => {
      if (!currentUsername) return false;
      
      const matchesTab = {
        'my': () => list.creator === currentUsername && !list.archived,
        'assigned': () => Array.isArray(list.assignees) && 
                         list.assignees.includes(currentUsername) && 
                         !list.archived,
        'archived': () => list.creator === currentUsername && list.archived
      };
      
      return matchesTab[activeTab]?.() || false;
    });
  }, [lists, currentUsername, activeTab]);

  // Sort lists by creation date, newest first
  const sortedLists = [...filteredLists].sort((a, b) => 
    new Date(b.created_at) - new Date(a.created_at)
  );

  if (!currentUsername) {
    return <div className="container">Loading...</div>;
  }

  const getEmptyStateMessage = () => {
    switch(activeTab) {
      case 'my': return "You haven't created any todo lists yet";
      case 'assigned': return "No todo lists are assigned to you";
      case 'archived': return "You don't have any archived lists";
      default: return "No lists to display";
    }
  };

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
        <div 
          className={`tab ${activeTab === 'archived' ? 'active' : ''}`}
          onClick={() => setActiveTab('archived')}
        >
          Archived
        </div>
      </div>

      {sortedLists.length === 0 && (
        <div className="card empty-state">
          {getEmptyStateMessage()}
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

  const archiveList = async () => {
    if (username !== list.creator) return;
    await room.collection('todolist').update(list.id, {
      archived: true
    });
  };

  const unarchiveList = async () => {
    if (username !== list.creator) return;
    await room.collection('todolist').update(list.id, {
      archived: false
    });
  };

  const deleteList = async () => {
    if (username !== list.creator) return;
    if (!confirm('Are you sure you want to permanently delete this list?')) return;
    
    // Delete all todo items in the list
    const deleteItemPromises = items.map(item =>
      room.collection('todoitem').delete(item.id)
    );
    await Promise.all(deleteItemPromises);
    
    // Delete the list itself
    await room.collection('todolist').delete(list.id);
  };

  const sortedItems = [...items].sort((a, b) => 
    new Date(a.created_at) - new Date(b.created_at)
  );

  return (
    <div className="card">
      <div className="list-header">
        <h2>{list.title}</h2>
        {username === list.creator && (
          <div className="list-actions">
            {list.archived ? (
              <>
                <button onClick={unarchiveList} className="secondary-button">
                  Unarchive
                </button>
                <button onClick={deleteList} className="danger-button">
                  Delete
                </button>
              </>
            ) : (
              <button onClick={archiveList} className="secondary-button">
                Archive
              </button>
            )}
          </div>
        )}
      </div>
      
      <div className="user-list">
        {list.assignees?.map(assignee => (
          <div key={assignee} className="user-chip">
            <img src={`https://images.websim.ai/avatar/${assignee}`} alt={assignee} />
            @{assignee}
          </div>
        ))}
      </div>
      
      {username === list.creator && !list.archived && (
        <input
          type="text"
          placeholder="Add new item..."
          onKeyUp={addItem}
        />
      )}
      
      {sortedItems.map(item => (
        <div 
          key={item.id}
          className={`todo-item ${item.completed ? 'completed' : ''}`}
        >
          <input
            type="checkbox"
            checked={item.completed}
            onChange={() => toggleItem(item)}
            disabled={!list.assignees?.includes(username) || list.archived}
          />
          {item.text}
        </div>
      ))}
      
      {list.archived && (
        <div className="archived-badge">Archived</div>
      )}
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
  const [todoItems, setTodoItems] = useState(['']); // Initialize with one empty item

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
    if (!title.trim() || !assignees.length) return;
    
    // Filter out empty todo items
    const validTodoItems = todoItems.filter(item => item.trim());
    if (validTodoItems.length === 0) return;

    // Create the todo list
    const newList = await room.collection('todolist').create({
      title: title.trim(),
      creator: username,
      assignees: [...assignees],
      created_at: new Date().toISOString()
    });

    // Create all todo items for the list
    const itemPromises = validTodoItems.map(itemText => 
      room.collection('todoitem').create({
        listId: newList.id,
        text: itemText.trim(),
        completed: false,
        created_at: new Date().toISOString()
      })
    );

    await Promise.all(itemPromises);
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

  const addTodoItem = () => {
    setTodoItems([...todoItems, '']);
  };

  const updateTodoItem = (index, value) => {
    const newItems = [...todoItems];
    newItems[index] = value;
    setTodoItems(newItems);
  };

  const removeTodoItem = (index) => {
    if (todoItems.length <= 1) return;
    const newItems = todoItems.filter((_, i) => i !== index);
    setTodoItems(newItems);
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

        <h3>Todo Items</h3>
        {todoItems.map((item, index) => (
          <div key={index} className="todo-item-input">
            <input
              type="text"
              placeholder={`Todo item ${index + 1}...`}
              value={item}
              onChange={(e) => updateTodoItem(index, e.target.value)}
            />
            {todoItems.length > 1 && (
              <button 
                onClick={() => removeTodoItem(index)}
                className="remove-button"
              >
                &times;
              </button>
            )}
          </div>
        ))}
        <button onClick={addTodoItem} className="add-todo-button">
          Add Todo Item
        </button>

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
          <button 
            onClick={createList} 
            disabled={!title.trim() || !assignees.length || !todoItems.some(item => item.trim())}
          >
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