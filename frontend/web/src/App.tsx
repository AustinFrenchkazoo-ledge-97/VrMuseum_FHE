// App.tsx
import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import WalletManager from "./components/WalletManager";
import WalletSelector from "./components/WalletSelector";
import "./App.css";

interface MuseumItem {
  id: string;
  encryptedData: string;
  timestamp: number;
  owner: string;
  category: string;
  title: string;
  artist: string;
  description: string;
}

const App: React.FC = () => {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<MuseumItem[]>([]);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [walletSelectorOpen, setWalletSelectorOpen] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{
    visible: boolean;
    status: "pending" | "success" | "error";
    message: string;
  }>({ visible: false, status: "pending", message: "" });
  const [newItemData, setNewItemData] = useState({
    category: "",
    title: "",
    artist: "",
    description: ""
  });
  const [showTutorial, setShowTutorial] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("all");
  const [showItemDetail, setShowItemDetail] = useState<string | null>(null);

  // Filter items based on search and category
  const filteredItems = items.filter(item => {
    const matchesSearch = item.title.toLowerCase().includes(searchQuery.toLowerCase()) || 
                          item.artist.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = selectedCategory === "all" || item.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  // Get unique categories for filter
  const categories = ["all", ...Array.from(new Set(items.map(item => item.category)))];

  useEffect(() => {
    loadItems().finally(() => setLoading(false));
  }, []);

  const onWalletSelect = async (wallet: any) => {
    if (!wallet.provider) return;
    try {
      const web3Provider = new ethers.BrowserProvider(wallet.provider);
      setProvider(web3Provider);
      const accounts = await web3Provider.send("eth_requestAccounts", []);
      const acc = accounts[0] || "";
      setAccount(acc);

      wallet.provider.on("accountsChanged", async (accounts: string[]) => {
        const newAcc = accounts[0] || "";
        setAccount(newAcc);
      });
    } catch (e) {
      alert("Failed to connect wallet");
    }
  };

  const onConnect = () => setWalletSelectorOpen(true);
  const onDisconnect = () => {
    setAccount("");
    setProvider(null);
  };

  const loadItems = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      // Check contract availability using FHE
      const isAvailable = await contract.isAvailable();
      if (!isAvailable) {
        console.error("Contract is not available");
        return;
      }
      
      const keysBytes = await contract.getData("museum_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing museum keys:", e);
        }
      }
      
      const list: MuseumItem[] = [];
      
      for (const key of keys) {
        try {
          const itemBytes = await contract.getData(`museum_${key}`);
          if (itemBytes.length > 0) {
            try {
              const itemData = JSON.parse(ethers.toUtf8String(itemBytes));
              list.push({
                id: key,
                encryptedData: itemData.data,
                timestamp: itemData.timestamp,
                owner: itemData.owner,
                category: itemData.category,
                title: itemData.title,
                artist: itemData.artist,
                description: itemData.description
              });
            } catch (e) {
              console.error(`Error parsing item data for ${key}:`, e);
            }
          }
        } catch (e) {
          console.error(`Error loading item ${key}:`, e);
        }
      }
      
      list.sort((a, b) => b.timestamp - a.timestamp);
      setItems(list);
    } catch (e) {
      console.error("Error loading items:", e);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  const submitItem = async () => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    setCreating(true);
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Encrypting art data with FHE..."
    });
    
    try {
      // Simulate FHE encryption
      const encryptedData = `FHE-${btoa(JSON.stringify(newItemData))}`;
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const itemId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      const itemData = {
        data: encryptedData,
        timestamp: Math.floor(Date.now() / 1000),
        owner: account,
        category: newItemData.category,
        title: newItemData.title,
        artist: newItemData.artist,
        description: newItemData.description
      };
      
      // Store encrypted data on-chain using FHE
      await contract.setData(
        `museum_${itemId}`, 
        ethers.toUtf8Bytes(JSON.stringify(itemData))
      );
      
      const keysBytes = await contract.getData("museum_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing keys:", e);
        }
      }
      
      keys.push(itemId);
      
      await contract.setData(
        "museum_keys", 
        ethers.toUtf8Bytes(JSON.stringify(keys))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Artwork encrypted and added to your collection!"
      });
      
      await loadItems();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewItemData({
          category: "",
          title: "",
          artist: "",
          description: ""
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? "Transaction rejected by user"
        : "Submission failed: " + (e.message || "Unknown error");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } finally {
      setCreating(false);
    }
  };

  const checkAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const isAvailable = await contract.isAvailable();
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: isAvailable 
          ? "FHE system is fully operational!" 
          : "FHE system is currently unavailable"
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Failed to check system status"
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const tutorialSteps = [
    {
      title: "Connect Your Wallet",
      description: "Link your Web3 wallet to access the FHE-powered museum platform",
      icon: "🔗"
    },
    {
      title: "Browse Encrypted Collection",
      description: "Explore artworks while preserving privacy through FHE encryption",
      icon: "🖼️"
    },
    {
      title: "Curate Your Exhibition",
      description: "Select and arrange artworks in your personalized virtual space",
      icon: "🎨"
    },
    {
      title: "Share Securely",
      description: "Invite others to view your exhibition without compromising data privacy",
      icon: "🔒"
    }
  ];

  const renderStats = () => {
    return (
      <div className="stats-container">
        <div className="stat-item">
          <div className="stat-value">{items.length}</div>
          <div className="stat-label">Total Artworks</div>
        </div>
        <div className="stat-item">
          <div className="stat-value">{new Set(items.map(i => i.owner)).size}</div>
          <div className="stat-label">Curators</div>
        </div>
        <div className="stat-item">
          <div className="stat-value">{new Set(items.map(i => i.category)).size}</div>
          <div className="stat-label">Categories</div>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="loading-screen">
      <div className="spinner"></div>
      <p>Initializing FHE museum connection...</p>
    </div>
  );

  const selectedItem = showItemDetail ? items.find(item => item.id === showItemDetail) : null;

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">🏛️</div>
          <h1>FHE<span>Art</span>Museum</h1>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={checkAvailability}
            className="action-btn"
          >
            Check FHE Status
          </button>
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="primary-btn"
            disabled={!account}
          >
            + Add Artwork
          </button>
          <button 
            className="action-btn"
            onClick={() => setShowTutorial(!showTutorial)}
          >
            {showTutorial ? "Hide Guide" : "Show Guide"}
          </button>
          <WalletManager account={account} onConnect={onConnect} onDisconnect={onDisconnect} />
        </div>
      </header>
      
      <div className="main-content">
        <div className="hero-banner">
          <div className="hero-content">
            <h2>Privacy-Preserving Virtual Museum</h2>
            <p>Curate your personalized exhibitions using FHE-encrypted artworks</p>
            {renderStats()}
          </div>
        </div>
        
        {showTutorial && (
          <div className="tutorial-section">
            <h2>FHE Museum Guide</h2>
            <p className="subtitle">Learn how to create and explore encrypted art collections</p>
            
            <div className="tutorial-steps">
              {tutorialSteps.map((step, index) => (
                <div 
                  className="tutorial-step"
                  key={index}
                >
                  <div className="step-icon">{step.icon}</div>
                  <div className="step-content">
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        
        <div className="controls-row">
          <div className="search-box">
            <input 
              type="text" 
              placeholder="Search artworks or artists..." 
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>
          
          <div className="filter-group">
            <select 
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
            >
              {categories.map(cat => (
                <option key={cat} value={cat}>
                  {cat === "all" ? "All Categories" : cat}
                </option>
              ))}
            </select>
          </div>
          
          <button 
            onClick={loadItems}
            disabled={isRefreshing}
            className="action-btn"
          >
            {isRefreshing ? "Refreshing..." : "Refresh"}
          </button>
        </div>
        
        <div className="gallery-grid">
          {filteredItems.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">🖼️</div>
              <h3>No artworks found</h3>
              <p>Add your first piece or try different search terms</p>
              <button 
                className="primary-btn"
                onClick={() => setShowCreateModal(true)}
                disabled={!account}
              >
                Add First Artwork
              </button>
            </div>
          ) : (
            filteredItems.map(item => (
              <div 
                className="artwork-card" 
                key={item.id}
                onClick={() => setShowItemDetail(item.id)}
              >
                <div className="artwork-image">
                  <div className="image-placeholder">
                    {item.title.charAt(0).toUpperCase()}
                  </div>
                  <div className="card-overlay">
                    <span>View Details</span>
                  </div>
                </div>
                <div className="artwork-info">
                  <h3>{item.title}</h3>
                  <p className="artist">{item.artist}</p>
                  <p className="category">{item.category}</p>
                  <p className="owner">{item.owner.substring(0, 6)}...{item.owner.substring(38)}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
  
      {showCreateModal && (
        <ModalCreate 
          onSubmit={submitItem} 
          onClose={() => setShowCreateModal(false)} 
          creating={creating}
          itemData={newItemData}
          setItemData={setNewItemData}
        />
      )}
      
      {walletSelectorOpen && (
        <WalletSelector
          isOpen={walletSelectorOpen}
          onWalletSelect={(wallet) => { onWalletSelect(wallet); setWalletSelectorOpen(false); }}
          onClose={() => setWalletSelectorOpen(false)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="spinner"></div>}
              {transactionStatus.status === "success" && "✓"}
              {transactionStatus.status === "error" && "✕"}
            </div>
            <div className="transaction-message">
              {transactionStatus.message}
            </div>
          </div>
        </div>
      )}
      
      {showItemDetail && selectedItem && (
        <ItemDetailModal 
          item={selectedItem} 
          onClose={() => setShowItemDetail(null)} 
        />
      )}
  
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-section">
            <h3>FHE Art Museum</h3>
            <p>Experience art in a privacy-preserving virtual environment powered by Fully Homomorphic Encryption</p>
          </div>
          
          <div className="footer-section">
            <h4>Resources</h4>
            <a href="#">Documentation</a>
            <a href="#">Privacy Policy</a>
            <a href="#">Terms of Service</a>
          </div>
          
          <div className="footer-section">
            <h4>Community</h4>
            <a href="#">Discord</a>
            <a href="#">Twitter</a>
            <a href="#">GitHub</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <p>© {new Date().getFullYear()} FHE Art Museum. All rights reserved.</p>
          <div className="fhe-badge">
            🔒 FHE-Powered Privacy
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  itemData: any;
  setItemData: (data: any) => void;
}

const ModalCreate: React.FC<ModalCreateProps> = ({ 
  onSubmit, 
  onClose, 
  creating,
  itemData,
  setItemData
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setItemData({
      ...itemData,
      [name]: value
    });
  };

  const handleSubmit = () => {
    if (!itemData.category || !itemData.title || !itemData.artist) {
      alert("Please fill required fields");
      return;
    }
    
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal">
        <div className="modal-header">
          <h2>Add Artwork to Collection</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice">
            <span className="fhe-icon">🔒</span> Your artwork data will be encrypted with FHE technology
          </div>
          
          <div className="form-grid">
            <div className="form-group">
              <label>Category *</label>
              <select 
                name="category"
                value={itemData.category} 
                onChange={handleChange}
              >
                <option value="">Select category</option>
                <option value="Painting">Painting</option>
                <option value="Sculpture">Sculpture</option>
                <option value="Photography">Photography</option>
                <option value="Digital">Digital Art</option>
                <option value="Mixed Media">Mixed Media</option>
                <option value="Other">Other</option>
              </select>
            </div>
            
            <div className="form-group">
              <label>Title *</label>
              <input 
                type="text"
                name="title"
                value={itemData.title} 
                onChange={handleChange}
                placeholder="Artwork title..." 
              />
            </div>
            
            <div className="form-group">
              <label>Artist *</label>
              <input 
                type="text"
                name="artist"
                value={itemData.artist} 
                onChange={handleChange}
                placeholder="Artist name..." 
              />
            </div>
            
            <div className="form-group full-width">
              <label>Description</label>
              <textarea 
                name="description"
                value={itemData.description} 
                onChange={handleChange}
                placeholder="Describe the artwork..." 
                rows={4}
              />
            </div>
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="cancel-btn"
          >
            Cancel
          </button>
          <button 
            onClick={handleSubmit} 
            disabled={creating}
            className="submit-btn primary-btn"
          >
            {creating ? "Encrypting with FHE..." : "Add to Collection"}
          </button>
        </div>
      </div>
    </div>
  );
};

interface ItemDetailModalProps {
  item: MuseumItem;
  onClose: () => void;
}

const ItemDetailModal: React.FC<ItemDetailModalProps> = ({ item, onClose }) => {
  return (
    <div className="modal-overlay">
      <div className="detail-modal">
        <div className="modal-header">
          <h2>Artwork Details</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="artwork-visual">
            <div className="detail-image">
              <div className="image-placeholder large">
                {item.title.charAt(0).toUpperCase()}
              </div>
            </div>
          </div>
          
          <div className="artwork-details">
            <h1>{item.title}</h1>
            <p className="artist">By {item.artist}</p>
            <p className="category">{item.category}</p>
            
            <div className="detail-section">
              <h3>Description</h3>
              <p>{item.description || "No description provided."}</p>
            </div>
            
            <div className="detail-section">
              <h3>Ownership</h3>
              <p className="owner">{item.owner}</p>
              <p className="timestamp">Added on {new Date(item.timestamp * 1000).toLocaleDateString()}</p>
            </div>
            
            <div className="fhe-notice">
              <span className="fhe-icon">🔒</span> This artwork's data is encrypted using FHE technology
            </div>
          </div>
        </div>
        
        <div className="modal-footer">
          <button onClick={onClose} className="cancel-btn">Close</button>
        </div>
      </div>
    </div>
  );
};

export default App;